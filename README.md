# WhatsApp Me

Real-time messaging, voice notes, group chats, status stories, and WebRTC audio/video calls with offline support.

## Deploying to GitHub Pages

1. In your GitHub repository, open **Settings → Pages → Build and deployment**.
2. Set **Source** to **GitHub Actions** (do **not** select "Deploy from a branch", or GitHub Pages will serve raw source `index.html` instead of the built app).
3. Push to `main` (or run **Actions → Deploy to GitHub Pages → Run workflow**).
4. In **Firebase Console → Authentication → Settings → Authorized domains**, add your `<username>.github.io` domain (or custom domain) so Google sign-in works.

## Local Development

```bash
npm install
npm run dev
```

## Production Build

```bash
NODE_ENV=production npm run build
```
