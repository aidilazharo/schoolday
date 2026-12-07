import { defineConfig } from 'vite';
export default defineConfig(({mode}) => ({ base: ['pilot','production-site'].includes(mode) ? '/' : '/schoolday/' }));
