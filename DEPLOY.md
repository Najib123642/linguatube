# LinguaTube Deployment Guide

## Backend → Render (Free Tier)

1. Go to [render.com](https://render.com) and sign up (free)
2. Click **New** → **Web Service**
3. Connect your GitHub repo
4. Configure:
   - **Name**: `linguatube-backend`
   - **Root Directory**: `backend`
   - **Runtime**: Node
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
5. Add environment variables if needed (e.g., API keys for translation service)
6. Deploy → Your backend URL: `https://linguatube-backend.onrender.com`

> Note: Free tier spins down after 15 min of inactivity. First request after sleep takes ~30s.

## Frontend → Vercel (Free Forever)

1. Go to [vercel.com](https://vercel.com) and sign up (free)
2. Click **Import Project** → select your GitHub repo
3. Configure:
   - **Root Directory**: `frontend`
   - **Framework Preset**: Vite
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
4. Add environment variable:
   - `VITE_API_URL` = `https://linguatube-backend.onrender.com`
5. Deploy → Your URL: `https://linguatube.vercel.app`

## Share With Anyone

Just send the Vercel URL. Works on all devices, no install needed.

To install as a mobile app:
- **Android**: Open in Chrome → tap menu → "Add to Home Screen"
- **iOS**: Open in Safari → tap Share → "Add to Home Screen"

## Custom Domain (Optional)

1. Buy a domain (e.g., `linguatube.app` from Namecheap or Google Domains)
2. In Vercel: Settings → Domains → Add your domain
3. Update DNS records as instructed by Vercel
