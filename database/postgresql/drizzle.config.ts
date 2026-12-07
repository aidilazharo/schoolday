import {defineConfig} from 'drizzle-kit';
if(!process.env.DATABASE_URL) throw Error('DATABASE_URL is required');
export default defineConfig({dialect:'postgresql',schema:'./schema.ts',out:'./generated',dbCredentials:{url:process.env.DATABASE_URL}});
