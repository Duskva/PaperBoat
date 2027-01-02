/*
 * The macOS SDK supplies these declarations on a Mac. The off-platform
 * build needs just their public ABI, no private runtime or SDK files.
 */
#ifdef PAPER_CROSS
#import <objc/NSObject.h>
#include <stddef.h>
typedef struct { double x,y; } NSPoint;
typedef struct { double width,height; } NSSize;
typedef struct { NSPoint origin; NSSize size; } NSRect;
static inline NSRect NSMakeRect(double x,double y,double w,double h){return (NSRect){{x,y},{w,h}};}
static inline NSSize NSMakeSize(double w,double h){return (NSSize){w,h};}
enum {NSWindowStyleMaskTitled=1,NSWindowStyleMaskClosable=2,NSWindowStyleMaskMiniaturizable=4,NSWindowStyleMaskResizable=8,
    NSBackingStoreBuffered=2,NSApplicationActivationPolicyRegular=0,NSModalResponseOK=1,NSDataWritingAtomic=1,
    WKNavigationActionPolicyAllow=1,WKNavigationActionPolicyCancel=0};
@class NSURL, NSArray, NSDictionary, NSString, NSError, NSApplication, NSMenuItem, NSMenu, WKWebView, WKWebViewConfiguration, NSNotification, WKOpenPanelParameters, WKFrameInfo, WKScriptMessage, WKUserContentController, WKNavigationAction, WKWebsiteDataStore, NSWindow, NSView;
typedef long WKNavigationActionPolicy;
@protocol NSApplicationDelegate @end
@protocol WKUIDelegate @end
@protocol WKScriptMessageHandler @end
@protocol WKNavigationDelegate @end
@interface NSString : NSObject
@property(readonly) NSUInteger length;
@property(readonly) NSString *lastPathComponent;
@property(readonly) NSString *pathExtension;
@property(readonly) NSString *lowercaseString;
-(BOOL)isEqualToString:(NSString *)s;
-(BOOL)containsString:(NSString *)s;
+(instancetype)stringWithFormat:(NSString *)fmt,...;
@end
@interface NSNumber : NSObject
-(unsigned long long)unsignedLongLongValue;
@end
@interface NSURL : NSObject
@property(readonly) BOOL isFileURL;
@property(readonly) NSString *path;
@end
@interface NSURLRequest : NSObject
@property(readonly) NSURL *URL;
@end
@interface NSArray<T> : NSObject
+(instancetype)arrayWithObjects:(const id [])objects count:(NSUInteger)count;
-(BOOL)containsObject:(T)object;
@end
@interface NSDictionary<K,V> : NSObject
-(V)objectForKeyedSubscript:(K)key;
@end
@interface NSData : NSObject
-(instancetype)initWithBase64EncodedString:(NSString *)s options:(NSUInteger)flags;
-(BOOL)writeToURL:(NSURL *)url options:(NSUInteger)opts error:(NSError **)error;
@property(readonly) NSUInteger length;
@end
@interface NSMutableData : NSData
+(instancetype)dataWithCapacity:(NSUInteger)n;
-(void)appendData:(NSData *)data;
@end
@interface NSBundle : NSObject
+(NSBundle *)mainBundle;
-(NSURL *)URLForResource:(NSString *)n withExtension:(NSString *)ext;
@end
@interface NSView : NSObject
@end
@interface NSApplication : NSObject
+(instancetype)sharedApplication;
-(BOOL)setActivationPolicy:(long)policy;
@property(weak) id delegate;
@property(strong) NSMenu *mainMenu;
-(void)run;
-(void)activateIgnoringOtherApps:(BOOL)activate;
-(void)terminate:(id)sender;
@end
@interface NSMenuItem : NSObject
@property(strong) NSMenu *submenu;
+(NSMenuItem *)separatorItem;
@end
@interface NSMenu : NSObject
-(instancetype)initWithTitle:(NSString *)s;
-(void)addItem:(NSMenuItem *)item;
-(NSMenuItem *)addItemWithTitle:(NSString *)s action:(SEL)sel keyEquivalent:(NSString *)shortcut;
@end
@interface NSWindow : NSObject
-(instancetype)initWithContentRect:(NSRect)rect styleMask:(NSUInteger)mask backing:(NSUInteger)b defer:(BOOL)defer;
@property(copy) NSString *title;
@property NSSize minSize;
@property BOOL releasedWhenClosed;
@property(strong) NSView *contentView;
-(void)makeKeyAndOrderFront:(id)sender;
-(void)center;
@end
@interface NSSavePanel : NSWindow
+(instancetype)savePanel;
@property(copy) NSString *nameFieldStringValue;
@property BOOL canCreateDirectories;
@property(readonly) NSURL *URL;
-(void)beginSheetModalForWindow:(NSWindow *)w completionHandler:(void (^)(NSInteger result))completion;
@end
@interface NSOpenPanel : NSSavePanel
+(instancetype)openPanel;
@property BOOL allowsMultipleSelection;
@property BOOL canChooseDirectories;
@property BOOL canChooseFiles;
@property(readonly) NSArray<NSURL *> *URLs;
@end
@interface WKUserContentController : NSObject
-(void)addScriptMessageHandler:(id)handler name:(NSString *)name;
@end
@interface WKWebsiteDataStore : NSObject
+(instancetype)nonPersistentDataStore;
@end
@interface WKWebViewConfiguration : NSObject
@property(strong) WKUserContentController *userContentController;
@property(strong) WKWebsiteDataStore *websiteDataStore;
@end
@interface WKOpenPanelParameters : NSObject
@property(readonly) BOOL allowsMultipleSelection;
@end
@interface WKFrameInfo : NSObject
@property(readonly,getter=isMainFrame) BOOL mainFrame;
@property(readonly) NSURLRequest *request;
@end
@interface WKScriptMessage : NSObject
@property(readonly) id body;
@property(readonly) WKFrameInfo *frameInfo;
@property(readonly) WKWebView *webView;
@end
@interface WKNavigationAction : NSObject
@property(readonly) NSURLRequest *request;
@end
@interface WKWebView : NSView
-(instancetype)initWithFrame:(NSRect)frame configuration:(WKWebViewConfiguration *)config;
@property(weak) id UIDelegate;
@property(weak) id navigationDelegate;
@property(readonly) NSURL *URL;
-(id)loadFileURL:(NSURL *)file allowingReadAccessToURL:(NSURL *)accessURL;
-(void)evaluateJavaScript:(NSString *)s completionHandler:(void (^)(id,NSError *))handler;
@end
#else
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#endif
