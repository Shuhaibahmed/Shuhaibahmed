# Profile README setup

1. Back up your existing README. Copy the contents of this folder into the root of your existing public `Shuhaibahmed/Shuhaibahmed` clone. Include the hidden `.github` folder and `.gitignore`.
2. Commit and push to your default branch. Under **Actions**, open **Profile cards** and use **Run workflow** if the initial run did not start.
3. The first successful run replaces the labeled preview figures with data from the GitHub GraphQL API. The workflow uses the built-in `GITHUB_TOKEN` and runs daily, on relevant pushes and on demand.

## Editing and previewing

Run these commands with Node.js 22 or newer.

```sh
npm ci
npm run render
npm run preview
```

Open <http://127.0.0.1:4173/>. The controls switch between the two theme renders. To export an offline preview, run `node profile/preview.mjs github-readme-preview.html`.

Edit `profile/config.json` to change your profile details, projects and links. To change the portrait, replace `profile/avatar.jpg` and update its crop in the config, or set the crop to `null` to center-crop automatically. Disable `removeLightBackground` for an image with a colored background. Pull updates from the remote before editing.

Commits, pull requests and issues come from the same 365-day window as the calendar. Stars, repo totals and language bytes come from public repositories you own, excluding forks. Streaks count consecutive active days in the displayed calendar. The current streak can end yesterday if today has no contributions. Sample figures are used when the local data file is absent.

JetBrains Mono is distributed under the SIL Open Font License in `profile/FONT-LICENSE.txt`.
