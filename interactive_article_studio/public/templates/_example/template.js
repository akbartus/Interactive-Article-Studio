/* templates/_example/template.js — reference template ("Forest house sample").
 *
 * Copy this file to templates/<your-id>/template.js and change it. It shows
 * every api method once; see templates/README.md for the full reference.
 * Plain JavaScript, classic script: no import/export, no TypeScript.
 * Everything runs inside build(api); never touch editor internals directly.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  IAS.templates.register({
    id: "_example", // must equal the folder name
    title: "Forest house sample",
    category: "Sample",
    inspiredBy: "Classic scroll-driven orbit",
    description: "A cabin in the woods: one orbit path, three slides, a title card, text, 3D, image-hotspot and video sections.",
    thumbnail: "ui-assets/hero-sample-project.png", // normally templates/<id>/thumb.png (the default)
    estMinutes: 5,
    hidden: true, // reference only: shown in the gallery only when no other template is registered
    landing: "publish", // stage to open afterwards: "scene" | "camera" | "story" ("publish" now also opens Story › Article)

    build: async function (api) {
      // ── Project + look ───────────────────────────────────────────
      api.setProjectName("The forest house");
      api.setSky("#dfe7e2"); // api.setBackground() is the same thing
      api.setGrid(false);
      api.setEffects([{ type: "vignette" }]); // ids: api.listEffects()
      api.setSlideStyle({ background: "#fbf8f2", opacity: 95, width: 60, direction: "bottom-to-center" });

      // ── Scene ────────────────────────────────────────────────────
      api.log("Loading the house");
      await api.addModel("lib:cottage", { position: [0, 0, 0], name: "Cottage" });
      // Optional: fit an unknown model to 4 m and stand it on the ground:
      // await api.addModel(api.url("model.glb"), { position: [0, 0, 0], fit: 4, ground: true, center: true });

      api.addPrimitive("cone", { position: [3.6, 0.6, 3.2], radiusBottom: 0.35, radiusTop: 0, height: 1.2, color: "#d6452f", name: "Marker" });
      api.addPrimitive("cylinder", { position: [3.6, 0.02, 3.2], radius: 0.8, height: 0.04, color: "#1b1a17", opacity: 0.25, name: "Marker shadow" });

      api.addLabel("The cabin", { position: [0, 4.4, 0], size: 0.35, color: "#1b1a17", background: "#fbf8f2" });

      await api.addImagePlane(api.assets.images.hero, { position: [-4.5, 1.4, -2.5], rotation: [0, 35, 0], height: 1.6 });

      // Gaussian splats work the same way (left out of this sample to keep it light):

      // ── Camera path + slides ─────────────────────────────────────
      api.log("Generating the camera path");
      api.addCameraPath("Around the house", {
        type: "orbit",
        center: [0, 1.2, 0],
        radiusStart: 10,
        radiusEnd: 8,
        heightStart: 3.2,
        heightEnd: 2.2,
        startAngle: 35,
        endAngle: 395,
        frames: 360,
      });
      // Other path types:
      //   { type: "dolly", from: [0, 1.6, 12], to: [0, 1.6, 4], lookAt: [0, 1.2, 0], frames: 240 }
      //   { type: "flyover", points: [[-20, 12, 20], [0, 8, 5], [15, 5, -10]], frames: 480 }   // looks ahead
      //   { type: "keyframes", keys: [{ position: [6, 2, 6], lookAt: [0, 1, 0] }, { position: [-3, 1.6, 2], lookAt: [0, 2, 0] }], frames: 300 }

      api.addSlides("Around the house", [
        { frame: 20, duration: 80, html: "<h2>A house in the forest</h2><p>Scroll to circle the cabin.</p>" },
        { frame: 140, duration: 80, html: "<p>Every frame of this camera move is tied to the reader’s <strong>scroll</strong>.</p>" },
        { frame: 260, duration: 80, html: "<p><em>Text slides appear on chosen frame ranges.</em></p>" },
      ]);

      // ── Article ──────────────────────────────────────────────────
      api.log("Laying out the article");
      await api.setTitleCard({
        kicker: "Sample",
        title: "The forest house",
        dek: "A scroll-driven 3D story in three moves.",
        byline: "By Your Name · Photos: Studio samples",
        background: "#fbf8f2",
      });
      await api.addSection("text", {
        title: "Where we are",
        html: "<p>This sample mixes text with a scroll-driven 3D scene. Edit anything — the reader preview updates as you go.</p><p>Scroll down to start the camera move.</p>",
      });
      await api.addSection("3d", { title: "Around the house", path: "Around the house", height: 400, withSlides: true });
      await api.addSection("hotspot", {
        title: "Look closer",
        imageUrl: api.assets.images.hero,
        hotspots: [
          { x: 0.3, y: 0.4, type: "info", title: "Roof", text: "Click markers to read notes." },
          { x: 0.7, y: 0.6, type: "info", title: "Path", text: "Add as many as you need." },
        ],
      });
      await api.addSection("video", { title: "Scrubbed video", url: api.assets.video, scrollDuration: 250 });
      await api.addSection("audio", { title: "Listen", text: "Audio sections need a recorded file. Without one, the transcript is shown as text." });
      await api.addSection("text", {
        title: "What next?",
        html: "<p>Swap in your own model under <strong>Scene</strong>, record a path under <strong>Camera</strong>, write slides under <strong>Story</strong>, then export under <strong>Publish</strong>.</p>",
      });

      await api.wait(100);
    },
  });
})();
