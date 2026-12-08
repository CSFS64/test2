// Bundle the package's actual entry point rather than guessing a CDN distribution path.
import { build } from 'esbuild';
await build({
  stdin:{contents:"module.exports = require('mgrs')",resolveDir:process.cwd()},
  bundle:true,platform:'browser',format:'iife',globalName:'mgrs',
  target:'es2020',minify:true,legalComments:'inline',outfile:'assets/mgrs.js'
});
