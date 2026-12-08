// A missing optional bundle must never prevent the static map from loading.
import('./glass-bundle.js').catch(error => console.info('Using CSS glass fallback:',error.message));
