# Interactive Article Studio

Make scroll-driven interactive articles in 2D and 3D without writing code. Start from a
template or your own notes, add words, pictures, charts and 3D scenes, check the result, and
publish it on your own website. Free and open source, for the browser and the desktop.

**[Try the demo](https://akbartus.github.io/Interactive-Article-Studio/)** (nothing to install)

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

**Contents:** [Why it exists](#why-it-exists) · [How it works](#how-it-works) · [Features](#features) ·
[Install](#install-and-run) · [Demo](#what-the-demo-can-and-cannot-do) · [AI models](#ai-models-where-they-come-from) ·
[Limits](#limits) · [Settings](#settings) · [Developing](#developing) · [Licence](#licence)

## Why it exists

Interactive stories, with charts that change as you scroll, maps that draw a route or a camera
that flies through a 3D scene, usually need a developer and a designer. Many reporters and small
newsrooms have neither.

This project lets one person with no technical skills make such a story:

- **No code.** The steps follow the way a reporter works: title, words, visuals, check, publish.
- **No subscription.** The studio is free, and the finished article is a normal web page that you host yourself.
- **Private by default.** The AI runs on your own computer, so unpublished notes are not sent to an AI company.
- **Accuracy first.** The studio checks numbers, quotes, sources and layout, and marks what AI wrote.

It is made for journalists, but also suits teachers, museums, researchers and local organisations.

## How it works

| Step | What you do |
|---|---|
| **1. Title** | Headline, summary, byline, opening picture and article language |
| **2. Write** | Add and order the sections |
| **3. Visuals** | Add pictures, charts, maps, video, audio and interactives |
| **Scene** and **Camera** (3D articles only) | Build the 3D scene and choose how the camera moves as readers scroll |
| **Check** | Fix problems on phones, in the design and in the writing style |
| **Publish** | Download the article or get the code to embed it |

A live preview shows the article on a phone, tablet or desktop screen while you work.

## Features

### Starting an article

- **30 templates**: long reads, photo essays, interviews, data stories, timelines, travel, science, sports,
  museum objects, investigations and more. Six are for local news: city budget, ballot measure, flood
  risk, council decision, election results and development project.
- **2D or 3D**: each template comes as a light 2D article or with a live 3D scene.
- **Blank article**, in 2D or 3D.
- **Draft from my text**: the AI turns notes, a press release, a PDF or a spreadsheet into a draft.
- **Story sheets**: write in Word, Google Docs or a text file using the template's headings, then load it back.

### Words and pictures

- Text, pull quotes, key numbers, photo rows, chapter titles and pictures with scrolling text.
- **Pictures** with captions, credits, alt text and a focus point that stays in view on phones.
- **Sources**: a "How we did this" box, and source lines and data downloads for charts.
- **12 animation styles** for the whole article, or a different one for a section.
- **Your look**: logo, colours, fonts, text width and saved looks.
- **Article language**: English, Spanish, French or Portuguese for buttons and dates. Your own words are not translated.

### Interactives

| Type | What readers can do |
|---|---|
| **Chart** | Watch bars, lines or rings change as they scroll |
| **Map** | Follow a route stop by stop |
| **Timeline** | Step or swipe through events |
| **Before/after** | Drag a slider between two pictures |
| **Picture with notes** | Tap numbered dots to read more |
| **Picture sequence**, **Scroll video** | Move through pictures or a video by scrolling or sliding |
| **Story cards** | Tap through full-screen cards |
| **Annotated document** | Read notes on a document |
| **Data table** | Sort and search |
| **Find your place** | Type their town and see its numbers |
| **Compare places** | See two or three places side by side |
| **Where do you fit?** | Enter a number and see where they stand |
| **Calculator** | Move sliders and see the answer change |
| **Dot groups** | See dots regroup to explain a share of people |
| **You draw it**, **Guess the number**, **Quiz** | Make a guess, then see the answer |

### 3D scenes

- **Your own files**: GLB and GLTF models, Gaussian splats (`.splat`, `.ply`) and pictures.
- **Model library**: about 150 free models, such as buildings, vehicles, people, animals and nature.
- **Camera paths**: ready-made moves, point by point, drawn on a map or recorded while you fly.
- **Captions** tied to moments on the camera path, edited on a timeline.
- **Labels and pop-up pictures** with notes, video, audio, links and more.
- **Mood and effects**: 8 one-click moods and about 60 visual effects.
- **Something for scale**: a person, car, bus or sports field at true size.
- **Splat editor**: remove stray specks, crop and straighten a 3D scan.
- **WebSplat**: make a 3D scan from photos or 360° panoramas in the browser.

### Help from AI (optional)

The AI works with **text only**. It does not make or suggest pictures.

- **Draft**: writes an article from your text, into a template or from scratch.
- **Ask**: answers questions about the studio, and changes the article when you tell it to in plain words. One Undo reverses the whole request.
- **Data to story**: the studio works out the key facts from a table, and the AI writes around those facts.
- **Key points**: a three-bullet summary for you to approve.
- **Voice-over**: turns text into speech. In 3D sections readers can press **Listen & scroll**.
- **Web lookups** (off by default): checks facts on Wikipedia and other sources, and gets U.S. public data
  from the Census Bureau, National Weather Service, USGS and FEMA. You see each query before it is sent,
  unless you choose to skip that.

**Safeguards:** AI-written sections are marked and need a person's review before publishing, unless an editor
overrides it. A note can tell readers what AI did.

### Checks before publishing

- **Leftovers**: template words and pictures you have not replaced.
- **Layout**: hard-to-read colours, tiny text, long captions and cut-off labels, on phone and desktop.
- **Design**: opening, colour, spacing and ending, with one-click fixes.
- **House style**: numbers, dates, money, titles, quotes and spelling, in American or British newsroom styles.
- **Pacing**: a warning when captions pass too fast to read.

### Publishing

- **ZIP file** for your website, with an option to work without internet, or a single HTML page.
- **Embed** in WordPress, Drupal or Joomla with the included plugins, or in Wix with embed code.
- **Preview link** and QR code for people on your network.
- **Reader statistics** for preview links, without cookies.
- **Share picture** for social media.
- **Video version** of a 3D article, without sound.

### For readers

- Works on phones and computers.
- **Reading settings**: text size, less motion and high-contrast captions.
- Alt text, keyboard controls and data tables behind charts for screen readers.
- **Ask this article** (optional): readers type a question and get matching passages from the text.

### Working together

- **Accounts and roles**: Admin, Editor, 3D editor and Reviewer.
- **Live editing** through an invite link, with comments, mentions and saved versions.
- **Autosave**, 50 steps of undo, and recovery after a crash or page refresh.

The **Help** button explains each part with pictures.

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

**Desktop app:** you can build it for macOS and Windows with Electron. There is no ready-made
download at the moment. See [DESKTOP.md](interactive_article_studio/docs/DESKTOP.md).

## What the demo can and cannot do

The [demo](https://akbartus.github.io/Interactive-Article-Studio/) is the studio without its server.

| Works in the demo | Needs the installed version |
|---|---|
| Templates and editing in 2D and 3D | Accounts, shared projects and live editing |
| Checks and Help | Voice-over |
| Downloading the finished article | Preview links and reader statistics |
| AI writing, after downloading a model (2.9 GB or more) | Web search, Census and weather data |

Your article is kept only in your own browser, so download a copy to keep it. Uploaded files may
have to be added again after a refresh. A computer with a recent Chrome or Edge works best.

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

**AI writing** runs in the browser and needs WebGPU: a recent Chrome or Edge, or the desktop app. The
browser downloads the model once and keeps it; clearing the browser's data removes it. If you
already have the files, put the folder `gemma-4-e2b-it-onnx` or `gemma-4-e4b-it-onnx` in a folder
of your choice and start the studio with `IAS_MODELS_DIR` set to that folder.

**Voice-over** needs its model once. It is saved in `models/kokoro/`:

```sh
npm run get-voice
```

**WebSplat** needs WebGPU for training. Two optional files are not included:

- `opencv.js`, for finding camera positions. Put it in `interactive_article_studio/public/websplat/`.
- A FreeSplatter model (`.gguf`), for making a scan from 2–4 photos. Tencent's licence says it is not
  intended for use in the European Union.

See [NOTICE-STUDIO.md](interactive_article_studio/public/websplat/NOTICE-STUDIO.md).

## Limits

- **AI makes mistakes.** Check every fact, name and quote before you publish.
- **You need your own website** to publish. Preview links work only while your computer and the studio are running.
- **The editor needs internet**: some libraries and fonts load from public CDNs.
- **3D is heavy.** Large models and splats can be slow on older phones and computers.
- **House style** is written for English. Other languages get only the general checks.
- **Public data** sources cover the United States.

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

## Developing

Plain JavaScript, no build step. The server is `server.js` and `server-*.js`; the studio is in `public/`.

```sh
npm test
```

- [Story file format](interactive_article_studio/docs/STORY-FORMAT.md)
- [Story sheet examples](interactive_article_studio/docs/STORY-SHEET-EXAMPLES.md)
- [How templates work](interactive_article_studio/public/templates/README.md)

## Licence

The studio's own code, including WebSplat, is MIT ([LICENSE](LICENSE)). Models, textures and libraries made by
others keep their own licences: see
[THIRD_PARTY_NOTICES.md](interactive_article_studio/THIRD_PARTY_NOTICES.md) and the
[model library credits](interactive_article_studio/public/assets/library/CREDITS.md).
