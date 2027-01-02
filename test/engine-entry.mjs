import * as outputs from '../src/outputs.mjs'
import * as core from '../src/core.mjs'
import * as converter from '../src/convert.mjs'
import * as pdf from '../src/pdf.mjs'
import * as images from '../src/images.mjs'
import * as resources from '../src/resources.mjs'
globalThis.testKit={...core,...converter,...pdf,...images,...resources,...outputs}
document.body.prepend('ready')
