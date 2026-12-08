// Keep the published version of the JS bundle aligned with the preview HTML.
import('./glass-bundle.js'+new URL(import.meta.url).search).catch(error=>console.info('Using CSS glass fallback:',error.message));
