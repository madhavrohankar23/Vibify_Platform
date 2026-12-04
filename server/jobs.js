import { cleanupStories } from './services/stories.js';
import { processEmbeddings } from './services/embeddings.js';
export function startJobs() {
  let running = false, stopped = false, active = Promise.resolve();
  const work = async () => {
    if (running || stopped) return;
    running = true;
    try { await cleanupStories(); await processEmbeddings(); }
    catch (error) { console.error(JSON.stringify({ component: 'social-jobs', error: error.name })); }
    finally { running = false; }
  };
  const run = () => { if (!running && !stopped) active = work(); return active; };
  const timer = setInterval(run, 15000); timer.unref(); void run();
  return async () => { stopped = true; clearInterval(timer); await active; };
}
