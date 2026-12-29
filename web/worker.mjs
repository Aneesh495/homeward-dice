import { exactStudy } from './core/exact.mjs';
import { sampleStudy } from './core/bots.mjs';

self.addEventListener('message', ({ data: { cfg, state, policy } }) => {
  try {
    try { self.postMessage(exactStudy(cfg, state)); }
    catch (error) {
      if (!['outside_exact_slice', 'exact_budget', 'nonabsorbing_slice'].includes(error.code)) throw error;
      self.postMessage({ ...sampleStudy(cfg, state, { policy }), limit: error.message });
    }
  } catch (error) {
    self.postMessage({ error: error.message });
  }
});
