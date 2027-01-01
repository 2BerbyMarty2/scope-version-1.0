# Full-page Annotation mockups

[Images](images.png) · [Annotate](annotate.png) · [Preprocess](preprocess.png)

The canvas, project header and image navigation follow the current editor. The right panel shows the three selected designs. The mockups are visual references. Use the corrections below for control behavior and wording.

## Proof check

| Priority | Tab | What to correct |
| --- | --- | --- |
| High | Images | The canvas and footer show the reviewed `shapes-000-a.jpg`, but the first unreviewed thumbnail has a green selection outline. Reserve that outline for the open image. If its group is collapsed, name the open file in the footer and label the queue candidate **Next unreviewed**. Use filenames and thumbnails from the same image set. |
| High | Preprocess | **Preview** is active with Grayscale enabled, yet the canvas is still in color. Show the actual processed result and its dimensions. Keep box overlays in their class colors. If the preview is loading or failed, show that state beside the switch. |
| High | Preprocess | **Run on folder** pairs with **All images in project** in the mockup. Show the selected source folder and its image count. Keep the destination choice visible before the user starts the job. |
| Medium | Annotate | The crop, box on the canvas and X/Y/W/H fields must describe the same rectangle. Populate all three from the selected box. Label the values as pixels, keep the box inside the image, and route committed edits through undo. Hide or disable box navigation when there is only one box. |
| Medium | Annotate | Give adding and editing classes a visible entry point beside the palette. Label the class picker in the inspector **Box class** and distinguish it from the palette choice for drawing new boxes. Keep the box inspector collapsed when nothing is selected. |
| Medium | Preprocess | Grayscale shows both an **On** switch and an **Enabled** checkbox. Keep the enabled checkbox and use the value cell only for actual parameters. Use **Save changes** for an existing recipe and **Save as new** for a copy or an unsaved recipe. |
| Medium | All | The mockups use a wider sidebar than the current 288 px panel. Test at 288 px before committing the layout. Wrap the four box coordinates into two rows and put step values below their step name when the table is too narrow. Keep the canvas the largest area. |

At phone widths, let image navigation and save status occupy separate rows. The current baseline screenshot already shows them overlapping at 390 px. Check keyboard access to step reordering and ensure focus, selection and review states remain distinguishable in text as well as color.

The review covers the images and the current implementation. The revised controls still need an interactive layout check before shipping.

[Current page screenshots](../annotation-current/README.md) · [Selected sidebar direction](../annotation-options/README.md)
