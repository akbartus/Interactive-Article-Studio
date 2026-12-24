# Interactive Article Studio

A free tool for making scroll-driven interactive articles in 2D and 3D, without
writing code. Start from a template, replace the words and pictures, check it, and
publish it as a web page. It runs in the browser or as a desktop app.

**[Try the demo](https://akbartus.github.io/Interactive-Article-Studio/)** in your browser, with nothing to install.

<table>
  <tr>
    <td><img src="interactive_article_studio/public/help/img/shot-editor.webp" alt="The editor with a 3D story and its phone preview"></td>
    <td><img src="interactive_article_studio/public/help/img/shot-templates.webp" alt="The template picker"></td>
  </tr>
  <tr>
    <td><img src="interactive_article_studio/public/help/img/shot-camera.webp" alt="The Camera step with saved camera paths"></td>
    <td><img src="interactive_article_studio/public/help/img/shot-block-editor.webp" alt="The editor for charts, maps and other 2D blocks"></td>
  </tr>
</table>

## What it does

- **30 templates**: news features, data stories, timelines, civic explainers, 3D scenes.
- **Words and pictures (2D)**: charts, maps, before/after sliders, pictures with notes, timelines and more.
- **3D scenes**: GLB/GLTF models and Gaussian splats, a built-in model library, light and effects, and camera paths that follow the scroll.
- **Splat tools**: a splat editor, and WebSplat to make a splat from photos.
- **Story sheets**: write the story in Word, Google Docs or a text file, then load it into a template.
- **AI writing (optional)**: drafts and edits text on your own computer.
- **Voice-over (optional)**: makes speech from text on your own computer.
- **Checks**: layout on phones, alt text, house style and other problems, before you publish.
- **Publishing**: HTML or ZIP download, a link from your own server, embed code, and a WordPress plugin.
- **Teamwork**: accounts, roles, shared projects and comments.

The **Help** button in the studio explains each part with pictures.

## Install and run

You need [Node.js](https://nodejs.org) 22.13 or newer and a recent Chrome, Edge, Firefox or Safari.

```sh
git clone https://github.com/akbartus/Interactive-Article-Studio.git
cd Interactive-Article-Studio/interactive_article_studio
npm install
npm start
```

Open http://localhost:3000. The first visit asks you to create the admin account.

To reset a forgotten password, run `node tools/reset-password.mjs`.

An internet connection is needed: A-Frame add-ons, the text editor and fonts load from public CDNs.

## The demo

The [demo](https://akbartus.github.io/Interactive-Article-Studio/) is the studio without its
server. Templates, editing, 3D scenes, Help and downloading the finished article work. Your
article is kept only in your own browser, so download a copy to keep it. These parts need the
installed version: accounts and shared projects, voice-over, web search and publishing to a link.
A computer with a recent Chrome or Edge works best.

## AI models: where they come from

The AI features are optional. The models are not in this repository. They are downloaded from
[Hugging Face](https://huggingface.co), and no account is needed.

| Model | Used for | Size | Downloaded from | When |
|---|---|---|---|---|
| Gemma 4 E2B ("Faster, good quality") | AI writing | 2.9 GB | [onnx-community/gemma-4-E2B-it-ONNX](https://huggingface.co/onnx-community/gemma-4-E2B-it-ONNX) | When you set up the AI in the studio and choose it |
| Gemma 4 E4B ("Best quality, slower") | AI writing | 4.9 GB | [onnx-community/gemma-4-E4B-it-ONNX](https://huggingface.co/onnx-community/gemma-4-E4B-it-ONNX) | The same |
| Kokoro 82M | Voice-over | about 120 MB | [onnx-community/Kokoro-82M-v1.0-ONNX](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) | When you run `npm run get-voice` |

The models run on your own computer: your text is not sent to Hugging Face.

`npm install` also gets one 0.5 MB library file, the official Transformers.js browser build, from
the jsDelivr CDN and checks its fingerprint. If that failed, run `npm run get-ai-runtime`.

### AI writing

The AI writes and edits **text only**. It does not make or suggest pictures: add your
own with **Replace picture** or **Pick from library**.

- **Draft from my text** turns notes, a press release or a file into an article.
- **Ask** (top bar, or Ctrl/⌘+K) answers questions about the studio and changes the article when you ask.

Both run in the browser and need WebGPU (recent Chrome or Edge, or the desktop app). The
browser downloads the model once and keeps it in its own storage; clearing the browser's data
removes it. If you already have the files, put the folder `gemma-4-e2b-it-onnx` or
`gemma-4-e4b-it-onnx` in a folder of your choice and start the studio with `IAS_MODELS_DIR`
set to that folder.

### Voice-over

Download the voice model once. It is saved in `models/kokoro/`:

```sh
npm run get-voice
```

## WebSplat

WebSplat makes Gaussian splats from photos in the browser. Open it from
**Scene → Capture**, or at http://localhost:3000/websplat/index.html. Training needs WebGPU.

Some optional model files are not included. They go in `interactive_article_studio/public/websplat/`:

- `opencv.js` (camera poses)
- `small.onnx`, `medium.onnx`, `large.onnx` (FlipBook depth). Only `small.onnx` may be used
  commercially; the other two are CC-BY-NC-4.0.

See [NOTICE-STUDIO.md](interactive_article_studio/public/websplat/NOTICE-STUDIO.md).

## Settings

All optional, set as environment variables:

| Variable | What it does |
|---|---|
| `PORT` | Port to use (3000) |
| `IAS_MODELS_DIR` | Folder with the Gemma model folders |
| `IAS_AUTH=off` | No accounts. Only for a computer nobody else can reach |
| `IAS_BRAVE_KEY`, `IAS_GOOGLE_KEY` + `IAS_GOOGLE_CX`, `IAS_SEARXNG_URL` | Web search for the web lookups |
| `IAS_CENSUS_KEY` | US Census data lookups |

Projects, uploads and accounts are saved in the app folder (`database.db`, `public/uploads/`,
`public/audio/`). Git ignores them. Back them up yourself.

## Desktop app

macOS and Windows builds use Electron. See [DESKTOP.md](interactive_article_studio/docs/DESKTOP.md).

## Developing

Plain JavaScript, no build step. The server is `server.js` and `server-*.js`; the studio is in `public/`.

```sh
npm test
```

- [Story file format](interactive_article_studio/docs/STORY-FORMAT.md)
- [Story sheet examples](interactive_article_studio/docs/STORY-SHEET-EXAMPLES.md)
- [How templates work](interactive_article_studio/public/templates/README.md)

## Changes in 0.0.3

- New interface: Title, Write, Visuals, Check and Publish steps, with a live preview.
- 2D articles, 30 templates and a 3D model library.
- Story sheets, a splat editor, WebSplat and a Help center.
- AI writing on your own computer.
- Publishing to a link, embeds and a WordPress plugin.
- Accounts, roles and shared projects.
- The database is no longer stored in the repository.

## Licence

The studio's own code, including WebSplat, is MIT ([LICENSE](LICENSE)). Models, textures and libraries made by
others keep their own licences: see
[THIRD_PARTY_NOTICES.md](interactive_article_studio/THIRD_PARTY_NOTICES.md) and the
[model library credits](interactive_article_studio/public/assets/library/CREDITS.md).
