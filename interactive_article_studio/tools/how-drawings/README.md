# "How it works" drawings

The three step pictures of every template in the template chooser, drawn in code (no image AI, no libraries).

    node tools/how-drawings/build.mjs [--json] [template-id …]

`kit.mjs` holds the shared objects and page parts, `scenes/<template-id>.mjs` one scene per template. The pictures
are written to `public/templates/<id>/how/3d1.svg … 2d3.svg`; `--json` also updates `HOW-IT-WORKS.json`.

## Rules

1. One template = one scene function `(cam, options) => scene`. All its pictures, 3D and 2D, call that same function.
   Same objects, same places, same colours. Between steps only the camera (yaw, pitch, zoom, at) moves and the
   thing the caption talks about is added or changed (a route, a pin, a card, water rising).
2. Each picture must show what its caption says, and a reader who sees only the three pictures must see three
   different steps. Compare them side by side.
3. Shared objects (house, tree, bush, person, car, truck, tower, hall, boat, bench, lamp, coins, mountain, sign,
   columns, pin, camera) always come from the kit, never redrawn, so they look the same in every template.
   Objects only one template needs are built from box, cyl, cone, gable, prism, ball and mesh in the scene file.
4. 3D pictures: the scene stands on `s.board()`, the film camera shows the reader's viewpoint moving (dashed red
   line = its route), caption cards at the lower left. 2D pictures: `page()` with the picture window at the top
   (PAGE.x, PAGE.y, PAGE.w, 440) and the same scene seen from the front (yaw 0, pitch about 13, no board, `sky()`).
5. `scroll(0)`, `scroll(0.5)`, `scroll(1)` in steps 1, 2, 3 of every strip. Red is for the thing that matters.
6. No words in the drawings; text is drawn as bars (`bars`, `card`). Numbers that belong to the template go in the
   step's `nums` list: the page shows them as chips across the top 9–20% of the picture, so keep that strip calm.
7. Nothing important cut off at the edge, nothing floating, no object poking through another. Every picture has an
   `alt` text: one plain sentence.
8. Under 90 KB per picture.
