#import "Bridge.h"

@interface BoatApp : NSObject <NSApplicationDelegate,WKUIDelegate,WKScriptMessageHandler,WKNavigationDelegate>
@property(nonatomic,strong) NSWindow *window;
@property(nonatomic,strong) WKWebView *web;
@property(nonatomic,strong) NSURL *localPage;
@property(nonatomic,strong) NSMutableData *data;
@property(nonatomic,copy) NSString *fileName;
@property(nonatomic) NSUInteger expected;
@property(nonatomic) BOOL panelOpen;
@end

@implementation BoatApp
- (void)applicationDidFinishLaunching:(NSNotification *)n {
    NSApplication *app=[NSApplication sharedApplication];
    NSMenu *main=[[NSMenu alloc] initWithTitle:@"纸舟"];
    NSMenuItem *root=[[NSMenuItem alloc] init];
    [main addItem:root];
    NSMenu *appMenu=[[NSMenu alloc] initWithTitle:@"纸舟"];
    root.submenu=appMenu;
    [appMenu addItemWithTitle:@"隐藏纸舟" action:@selector(hide:) keyEquivalent:@"h"];
    [appMenu addItem:[NSMenuItem separatorItem]];
    [appMenu addItemWithTitle:@"退出纸舟" action:@selector(terminate:) keyEquivalent:@"q"];
    NSMenuItem *edit=[[NSMenuItem alloc] init];
    [main addItem:edit];
    NSMenu *ed=[[NSMenu alloc] initWithTitle:@"编辑"];
    edit.submenu=ed;
    [ed addItemWithTitle:@"撤销" action:@selector(undo:) keyEquivalent:@"z"];
    [ed addItemWithTitle:@"剪切" action:@selector(cut:) keyEquivalent:@"x"];
    [ed addItemWithTitle:@"复制" action:@selector(copy:) keyEquivalent:@"c"];
    [ed addItemWithTitle:@"粘贴" action:@selector(paste:) keyEquivalent:@"v"];
    [ed addItemWithTitle:@"全选" action:@selector(selectAll:) keyEquivalent:@"a"];
    NSMenuItem *win=[[NSMenuItem alloc] init];
    [main addItem:win];
    NSMenu *wm=[[NSMenu alloc] initWithTitle:@"窗口"];
    win.submenu=wm;
    [wm addItemWithTitle:@"最小化" action:@selector(performMiniaturize:) keyEquivalent:@"m"];
    [wm addItemWithTitle:@"关闭" action:@selector(performClose:) keyEquivalent:@"w"];
    app.mainMenu=main;
    NSRect frame=NSMakeRect(0,0,1100,780);
    self.window=[[NSWindow alloc] initWithContentRect:frame
        styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskClosable|NSWindowStyleMaskResizable|NSWindowStyleMaskMiniaturizable
        backing:NSBackingStoreBuffered defer:NO];
    self.window.title=@"纸舟 · 文件转换";
    [self.window setReleasedWhenClosed:NO];
    self.window.minSize=NSMakeSize(390,540);
    WKWebViewConfiguration *conf=[[WKWebViewConfiguration alloc] init];
    conf.websiteDataStore=[WKWebsiteDataStore nonPersistentDataStore];
    [conf.userContentController addScriptMessageHandler:self name:@"paperBoat"];
    self.web=[[WKWebView alloc] initWithFrame:frame configuration:conf];
    self.web.UIDelegate=self;
    self.web.navigationDelegate=self;
    self.window.contentView=self.web;
    self.localPage=[[NSBundle mainBundle] URLForResource:@"PaperBoat" withExtension:@"html"];
    if(self.localPage)[self.web loadFileURL:self.localPage allowingReadAccessToURL:self.localPage];
    [self.window center];
    [self.window makeKeyAndOrderFront:nil];
    [app activateIgnoringOtherApps:YES];
}
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)sender {return YES;}
- (void)webView:(WKWebView *)v decidePolicyForNavigationAction:(WKNavigationAction *)action
        decisionHandler:(void (^)(WKNavigationActionPolicy))done {
    NSURL *url=action.request.URL;
    BOOL allow=v==self.web && url.isFileURL && [url.path isEqualToString:self.localPage.path];
    done(allow?WKNavigationActionPolicyAllow:WKNavigationActionPolicyCancel);
}
- (void)webView:(WKWebView *)view runOpenPanelWithParameters:(WKOpenPanelParameters *)parameters
        initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(NSArray<NSURL *> *))completion {
    if(![frame isMainFrame] || view!=self.web || self.panelOpen){completion(nil);return;}
    NSOpenPanel *p=[NSOpenPanel openPanel];
    p.canChooseDirectories=NO;
    p.canChooseFiles=YES;
    p.allowsMultipleSelection=parameters.allowsMultipleSelection;
    self.panelOpen=YES;
    [p beginSheetModalForWindow:self.window completionHandler:^(NSInteger code){
        self.panelOpen=NO;
        completion(code==NSModalResponseOK?p.URLs:nil);
    }];
}
- (void)reset {
    self.fileName=nil;
    self.data=nil;
    self.expected=0;
}
- (void)reply:(BOOL)ok cancelled:(BOOL)cancelled {
    [self reset];
    NSString *callback=cancelled?@"window.boatTransferFinished(true,'已取消保存')":
       (ok?@"window.boatTransferFinished(true,'文件已保存')":@"window.boatTransferFinished(false,'保存失败，请检查文件夹权限和可用空间。')");
    [self.web evaluateJavaScript:callback completionHandler:nil];
}
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (message.webView!=self.web || ![message.frameInfo isMainFrame] ||
        ![self.web.URL.path isEqualToString:self.localPage.path] || ![message.body isKindOfClass:[NSDictionary class]])return;
    NSDictionary *m=message.body;
    NSString *type=m[@"type"];
    if(![type isKindOfClass:[NSString class]])return;
    if([type isEqualToString:@"abort"]){[self reset];return;}
    if(self.panelOpen)return;
    if([type isEqualToString:@"begin"]){
        [self reset];
        NSString *name=m[@"name"];
        NSNumber *count=m[@"size"];
        NSArray *formats=@[@"pdf",@"docx",@"pptx",@"xlsx",@"png",@"jpg",@"webp",@"zip",@"txt"];
        if(![name isKindOfClass:[NSString class]] || name.length>190 || ![name.lastPathComponent isEqualToString:name] ||
            [name containsString:@":"] || ![formats containsObject:name.pathExtension.lowercaseString] ||
            ![count isKindOfClass:[NSNumber class]] || !count.unsignedLongLongValue || count.unsignedLongLongValue>250*1024*1024) {
            [self reply:NO cancelled:NO];return;
        }
        self.expected=(NSUInteger)count.unsignedLongLongValue;
        self.fileName=name;
        self.data=[NSMutableData dataWithCapacity:self.expected];
        return;
    }
    if(!self.data)return;
    if([type isEqualToString:@"data"]){
        NSString *s=m[@"chunk"];
        if(![s isKindOfClass:[NSString class]]||s.length>280000){[self reply:NO cancelled:NO];return;}
        NSData *part=[[NSData alloc] initWithBase64EncodedString:s options:0];
        if(!part||part.length+self.data.length>self.expected){[self reply:NO cancelled:NO];return;}
        [self.data appendData:part];
        return;
    }
    if(![type isEqualToString:@"end"]||self.data.length!=self.expected){[self reply:NO cancelled:NO];return;}
    NSSavePanel *p=[NSSavePanel savePanel];
    p.canCreateDirectories=YES;
    p.nameFieldStringValue=self.fileName;
    self.panelOpen=YES;
    [p beginSheetModalForWindow:self.window completionHandler:^(NSInteger result){
        self.panelOpen=NO;
        if(result!=NSModalResponseOK){[self reply:YES cancelled:YES];return;}
        BOOL ok=p.URL.isFileURL && [self.data writeToURL:p.URL options:NSDataWritingAtomic error:NULL];
        [self reply:ok cancelled:NO];
    }];
}
@end

int main(int argc, const char **argv) {
    @autoreleasepool {
        NSApplication *app=[NSApplication sharedApplication];
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        __attribute__((objc_precise_lifetime)) BoatApp *agent=[[BoatApp alloc] init];
        app.delegate=agent;
        [app run];
    }
    return 0;
}
