<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Web app builder

Tools and hand-off · **Partly here**. Part of it works on this website.

## What it is

A drag-and-drop studio that builds web apps which run in Docker.

## On this website

The Tools page has a Web app tab: eight elements (section, heading, text, image, button, card grid, form and data table) to click or drag onto a live preview, a layers list to drag them about, an inspector for content, style and data, previews at desktop, tablet and phone widths with columns set per width, an Element menu with keys, Undo and Redo, and Make version, which saves a ZIP holding the site, its data files, an nginx server, a Dockerfile, a Compose file and a README for the place it will run. Roll back returns to the version before, and Open project reads a project back in. Deploying it with docker compose, keeping each project as a Git repository, and rolling back a live version are on the desktop app's Web app builder page.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#webapp)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The Web app builder page uses the website's builder (eight elements, layers, previews at three widths, content, style and data) and adds what the website cannot do: each project is a folder and a Git repository in the app's data, Make version and Deploy commit the next version, and Deploy runs docker compose up on this computer or on a Docker host over SSH, then asks the site's /healthz. Roll back commits the version before the live one again as a new version and starts it, and Stop takes the container down. Tried only with a stand-in docker command and a local stand-in health check; a real Docker build has not been run. Appliance and Amazon images only save the version for the Deployment assistant. Reusable components and opening a project ZIP stay on the website.

## Settings

Open Tools and press Web app. Click an element to add it after the one selected, or drag it onto the preview or the layers. Pick where it runs, then press Make version and run docker compose up -d --build in the unzipped folder.

## When it goes wrong

A link that is not a web, mail or page link is kept out of the page, and the note under it turns amber. A picture that is not PNG, JPEG, WebP or GIF, or is over 4 MB, is named and left alone. A project file that does not match what the builder makes is refused with the reason. Every change can be undone, and Roll back keeps the newer version.

## Privacy

The page you build stays in this tab and is forgotten when it closes, unless you save its ZIP. The website does not start containers or reach any server; the made site reads only its own data files.

## How it was checked

Tests check adding, moving, wrapping, copying and deleting elements, copying a style, escaping every text, refusing bad links and project files, the files in each project and the ZIP read back, and the made site's script refreshing its cards and table from its data files. In a browser, adding by click, typing, levels, keys from the Element menu, Undo and Redo, columns per width, colour, data binding, Make version, Roll back and opening a project from its ZIP were tried. Dragging was not tried by hand, and the ZIP was not run in Docker here.

## Related

- [Visual installer builder](installer-builder.md): A studio for designing Windows installers without writing scripts.
- [Dockable panels](dockview-workspace.md): Panels can be moved, split, docked and floated, and the layout is saved.
- [Rich text editor](rich-text-editor.md): Any field for formatted text uses one bundled rich text editor.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/docker-app-builder.html) · [Every feature](README.md)
