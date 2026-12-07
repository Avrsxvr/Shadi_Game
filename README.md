# GAME DECK — Audio Guessing Game

Fast, lightweight static web app for hosting a song-guessing game with automatic Start and Pause/End timestamps across **Ads (11)**, **Serials (11)**, and **Cartoons (4)**.

## Features
- **Categories & Cross-Category Mixing**: Play `Ads`, `Serials`, `Cartoons`, or `All Mixed (26)` — plus `Mix All Categories`, `Shuffle`, `Include/Skip`, and `↑`/`↓` reordering.
- **Auto-Pause & Continue**: Starts at each track's `Start` timestamp, auto-pauses at `Pause` so players can guess, and resumes smoothly through the rest of the full song on `Continue`.
- **Easy Time Editing**: Drag the `START` or `PAUSE` lines directly on the timeline, or use `✎ START & PAUSE TIME` (`-1s`/`+1s`, `START HERE`, `PAUSE HERE`).
- **Blind / Mystery Mode**: `👁 HIDE ANSWER` masks the title and cover until players answer.
- **Slow-Network Ready**: `192 kbps` CBR MP3s (`Full_Audio/`), deferred next-track preloading, and edge caching via `vercel.json`.

## Deploy to Vercel via GitHub
1. Create a new repository on GitHub and push this folder (`Full_Videos/`, `Downloads_256kbps/`, `Serial_Songs/`, and `*.zip` are automatically excluded by `.gitignore`).
2. Import the repository on [Vercel](https://vercel.com/new).
3. Leave Framework Preset as **Other** and Output Directory blank/default (`.`), then click **Deploy**.
