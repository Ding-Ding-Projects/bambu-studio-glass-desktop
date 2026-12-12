// Copies the desktop app's interface kit into public/kit, for running this folder on its
// own (outside this repository). Inside the repository the server reads the kit straight
// from app/ui, and the container image gets its copy from the Dockerfile, so this copy is
// never committed.
//
//   node dev/sync-kit.mjs

import { cpSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ui = path.join(here, '..', '..', '..', 'app', 'ui');
const kit = path.join(here, '..', 'public', 'kit');
mkdirSync(kit, { recursive: true });
cpSync(path.join(ui, 'kit.css'), path.join(kit, 'kit.css'));
cpSync(path.join(ui, 'kit.js'), path.join(kit, 'kit.js'));
cpSync(path.join(ui, 'lib', 'match.js'), path.join(kit, 'match.js'));
cpSync(path.join(ui, 'fonts'), path.join(kit, 'fonts'), { recursive: true });
console.log(`Kit copied to ${kit}`);
