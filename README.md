# Date night for Aarohi

1. Supabase (supabase.com): New project > SQL Editor > paste supabase.sql > Run.
   From Project Settings copy the Project URL and the **secret** (service_role) key. Never share that key.
2. Redis (optional, upstash.com): create a database, copy the URL starting with rediss://
3. Copy .env.example to .env and fill it in. Choose a long ADMIN_PASSWORD.
4. On your computer (Node 22+): `npm install`, then `npm run dev`, open http://localhost:3000
5. Go live (render.com): push this folder to a private GitHub repo > New > Web Service >
   Build `npm install`, Start `npm start`, add the 4 values under Environment.
6. Click "admin" (bottom right): log in, write the title and letter, add photos and an MP3.
7. Reload the game, check every place, then send Aarohi the link.

Notes: iPhone HEIC photos may fail, so save them as JPG first. Anyone who has the link can see the site and photos.
On Render's free plan the first visit can be slow, so open the site just before she does.
