# Interactive Article Studio

An editor for making interactive 2D and 3D articles without writing code. It is free and open source,
and runs in the browser or as an app for Windows and Mac.

[Try the demo](https://akbartus.github.io/Interactive-Article-Studio/) · [Download for Windows or Mac](https://github.com/akbartus/Interactive-Article-Studio/releases/latest)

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

[Why I made it](#why-i-made-it) · [Features](#features) · [Install](#install) · [Demo](#demo) ·
[AI models](#ai-models) · [Limits](#limits) · [Settings](#settings) · [Licence](#licence)

## Why I made it

Articles with moving charts, maps or 3D scenes usually need a developer and a designer. Many reporters
and small newsrooms have neither. With this editor, one person can make such an article and put it on
their own website.

It is made for journalists. Teachers, museums and researchers can use it too.

## Features

You write the title, add sections, add visuals, check the article and publish it. 3D articles have two
more steps, one for the scene and one for the camera. A preview shows the article on a phone, tablet or
desktop screen as you work.

### Starting an article

There are 30 templates, each in a 2D and a 3D version. They include long reads, photo essays, interviews,
timelines, data stories, travel, science and sports. Six are for local news: city budget, ballot measure,
flood risk, council decision, election results and development project.

You can also start with a blank page, or write the text in Word or Google Docs and load it into a template.

### Text and pictures

- Quotes, key numbers, photo rows and chapter titles
- Captions, credits and alt text for pictures
- A "How we did this" box for sources and methods
- Your own logo, colours and fonts
- 12 animation styles, or none

### Charts, maps and interactives

| Type | What it does |
|---|---|
| Chart | Bars, lines or rings that change as the reader scrolls |
| Map | Shows a route stop by stop |
| Timeline | Goes through events one at a time |
| Before/after | Two pictures with a slider between them |
| Picture with notes | Numbered dots that open notes |
| Picture sequence, Scroll video | Pictures or video that move as the reader scrolls |
| Story cards | Full-screen cards to tap through |
| Annotated document | A document with notes on it |
| Data table | A table to sort and search |
| Find your place | Readers type their town and see its numbers |
| Compare places | Two or three places side by side |
| Where do you fit? | Readers enter a number and see where it falls |
| Calculator | Readers change the inputs and see the result |
| Dot groups | Dots that regroup to show shares of people |
| You draw it, Guess the number, Quiz | Readers answer first, then see the facts |

### 3D scenes

You can use your own models (`.glb`, `.gltf`), 3D scans (`.splat`, `.ply`) and pictures, or pick from about
150 free models that come with the studio.

The camera moves as the reader scrolls. You can choose a ready-made move, set it point by point, draw it on
a map or record it while you fly through the scene. Captions appear at the points you choose on the way.

There are lighting and colour effects, text labels, and people, cars and buses at true size to show scale.
A separate tool, WebSplat, makes a 3D scan from photos or 360° panoramas.

### AI

The AI is optional and runs on your own computer. It works with text only and does not make pictures.

- It can turn notes, a PDF or a spreadsheet into a first draft.
- It can change the article when you ask, for example "make section 3 shorter".
- It can suggest three key points for the top of the article.
- It can read text aloud for a voice-over.
- It can look up facts on Wikipedia and in U.S. government data. This is off until you turn it on.

Sections written by AI are marked, and the studio asks you to review them before you publish. You can add a
note telling readers what AI was used for.

### Checking

Before you publish, the studio looks for template text you forgot to replace, text that is hard to read on a
phone, captions that go by too fast, and mistakes in how numbers, dates and quotes are written. Many of these
have a button that fixes them.

### Publishing

- Download the article as a ZIP or a single HTML page and put it on your website.
- Embed it in WordPress, Drupal, Joomla or Wix.
- Share a preview link or QR code with people on your network, and see how far they read. No cookies are used.
- Make a picture for social media, or a silent video of a 3D article.

Readers can change the text size, reduce motion and raise the contrast. Articles work with a keyboard and a
screen reader.

### Working with others

People can have different roles: admin, editor, 3D editor or reviewer. Several people can edit the same article
at once and leave comments. Work is saved in the browser as you go, and you can undo the last 50 steps.

## Install

[Download the app](https://github.com/akbartus/Interactive-Article-Studio/releases/latest) for Windows or Mac.

To run it from the source code instead, you need [Node.js](https://nodejs.org) 22.13 or newer:

```sh
git clone https://github.com/akbartus/Interactive-Article-Studio.git
cd Interactive-Article-Studio/interactive_article_studio
npm install
npm start
```

Then open http://localhost:3000 and create the admin account. If you forget the password, run
`node tools/reset-password.mjs`.

## Demo

The [demo](https://akbartus.github.io/Interactive-Article-Studio/) runs without a server. You can use the templates, edit in 2D and 3D, run the checks and
download the article. AI writing needs a model download of 2.9 GB or more.

Voice-over, accounts, shared editing, preview links, web search, and Census and weather data need the
installed version.

The demo keeps your article in your browser only. Download a copy if you want to keep it.

## AI models

The models are downloaded from [Hugging Face](https://huggingface.co). You don't need an account, and your text
is not sent there.

| Model | Used for | Size | Source |
|---|---|---|---|
| Gemma 4 E2B (faster) | Writing | 2.9 GB | [onnx-community/gemma-4-E2B-it-ONNX](https://huggingface.co/onnx-community/gemma-4-E2B-it-ONNX) |
| Gemma 4 E4B (better, slower) | Writing | 4.9 GB | [onnx-community/gemma-4-E4B-it-ONNX](https://huggingface.co/onnx-community/gemma-4-E4B-it-ONNX) |
| Kokoro 82M | Voice-over | 120 MB | [onnx-community/Kokoro-82M-v1.0-ONNX](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) |

The studio asks before it downloads a writing model. In the browser, writing needs a recent Chrome or Edge.
If you already have the files, put the folder `gemma-4-e2b-it-onnx` or `gemma-4-e4b-it-onnx` in any folder and
set `IAS_MODELS_DIR` to that folder.

The voice model is included in the Windows and Mac apps. If you run from the source code, get it with
`npm run get-voice`.

`npm install` also downloads the Transformers.js library (0.5 MB) from jsDelivr. If that fails, run
`npm run get-ai-runtime`.

WebSplat can use two files that are not included: `opencv.js`, to work out camera positions, and a FreeSplatter
model, to make a scan from 2 to 4 photos. Tencent's licence says FreeSplatter is not intended for use in the
European Union. See [NOTICE-STUDIO.md](interactive_article_studio/public/websplat/NOTICE-STUDIO.md).

## Limits

- The AI makes mistakes. Check every fact, name and quote.
- You need your own website to publish. Preview links stop working when you close the studio.
- The editor needs internet, because some libraries and fonts load from the web.
- Large 3D scenes can be slow on older phones and computers.
- The studio itself is in English, including its menus, Help and voice-over voices. House style is also written
  for English; other languages get only the general checks.
- The government data covers the United States only.

## Settings

These environment variables are optional.

| Variable | What it does |
|---|---|
| `PORT` | Port number. The default is 3000 |
| `IAS_MODELS_DIR` | Folder that holds the Gemma model folders |
| `IAS_AUTH=off` | Turns accounts off. Use it only on a computer nobody else can reach |
| `IAS_BRAVE_KEY`, `IAS_GOOGLE_KEY` + `IAS_GOOGLE_CX`, `IAS_SEARXNG_URL` | Web search service for looking up facts |
| `IAS_CENSUS_KEY` | Key for U.S. Census data |

When you run from the source code, projects and accounts are saved in `database.db`, `public/uploads/` and
`public/audio/`. Git ignores them, so back them up yourself.

## Licence

The studio's own code, including WebSplat, is MIT ([LICENSE](LICENSE)). Models, textures and libraries made by
others keep their own licences: see
[THIRD_PARTY_NOTICES.md](interactive_article_studio/THIRD_PARTY_NOTICES.md) and the
[model library credits](interactive_article_studio/public/assets/library/CREDITS.md).
