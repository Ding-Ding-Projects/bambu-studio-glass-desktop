// SPDX-License-Identifier: AGPL-3.0-only
// Removing an Ink, as Bambu Studio deletes a filament from a project: the Inks after it move up one
// number, objects on it go to the first Ink left (or to the Ink picked in Merge with), and colour
// painting in it is rubbed out (or follows the merge). Reported on 2026-12-14: no way to remove an Ink.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../ui/lib/prepare.js');

test('Remove Ink renumbers objects as Bambu Studio does', () => {
  const r = P.inkRemoval(2);
  // Ink 2 goes: its objects go to Ink 1, Ink 3 and 4 become 2 and 3, Ink 1 stays.
  assert.deepEqual([1, 2, 3, 4, undefined].map(r.object), [1, 1, 2, 3, 1]);
  // Painting in Ink 2 is rubbed out (0 prints with the object's Ink); later Inks move up.
  assert.deepEqual([0, 1, 2, 3, 4].map(r.paint), [0, 1, 0, 2, 3]);
  // Removing Ink 1 puts its objects on the Ink that is now first.
  assert.deepEqual([1, 2, 3].map(P.inkRemoval(1).object), [1, 1, 2]);
  assert.equal(P.inkRemoval(0), null);
});

test('Merge with moves objects and painting to the chosen Ink, by its new number', () => {
  // Ink 1 merged into Ink 3: Ink 3 becomes Ink 2, and Ink 1's objects and painting go there.
  const r = P.inkRemoval(1, 3);
  assert.equal(r.into, 2);
  assert.deepEqual([1, 2, 3, 4].map(r.object), [2, 1, 2, 3]);
  assert.deepEqual([0, 1, 2, 3, 4].map(r.paint), [0, 2, 1, 2, 3]);
  // Ink 3 merged into Ink 1 keeps Ink 1's number.
  const back = P.inkRemoval(3, 1);
  assert.equal(back.into, 1);
  assert.deepEqual([1, 2, 3, 4].map(back.object), [1, 2, 1, 3]);
  assert.deepEqual([3].map(back.paint), [1]);
  // Merging an Ink into itself is a plain remove.
  assert.equal(P.inkRemoval(2, 2).into, 0);
});

test('Each plate drops the Ink from its Ink order and nozzle choice', () => {
  const r = P.inkRemoval(2);
  assert.deepEqual(r.order([3, 2, 1, 4]), [2, 1, 3]);
  assert.deepEqual(r.rows([[2, 10, 2, 4], [11, 20, 1]]), [[2, 10, 3], [11, 20, 1]]);
  assert.deepEqual(r.groups([1, 2, 2, 1]), [1, 2, 1]);
  assert.deepEqual(r.order(undefined), []);
});

test('The warning names up to three objects, then how many more', () => {
  assert.equal(P.inkUsersLine([]), '');
  assert.equal(P.inkUsersLine(['Cube', 'Cube', 'Lid']), 'Cube, Lid');
  assert.equal(P.inkUsersLine(['A', 'B', 'C', 'D', 'E']), 'A, B, C, and 2 more');
});

test('Each Ink slot has a menu with Remove and Merge with, and Remove asks with two keys', () => {
  const src = fs.readFileSync(path.join(__dirname, '../ui/preparepanel.js'), 'utf8');
  assert.match(src, /class: 'g-ibtn g-prep-slotmore'/);
  assert.match(src, /oncontextmenu: \(e\) => \{ e\.preventDefault\(\); slotMenu\(i/);
  assert.match(src, /label: `Merge with Ink \$\{s\.slot\}/);
  assert.match(src, /Kit\.confirmTwoKey\(\{ title: `Remove Ink \$\{n\}\?`/);
  assert.match(src, /the last Ink cannot be removed/);
  assert.match(src, /ui\.plate\.removeInk\(n, into\)/);
  // The two-key confirmation never asks for typing.
  assert.doesNotMatch(src.slice(src.indexOf('async function removeSlot')), /word:/);
  const plate = fs.readFileSync(path.join(__dirname, '../ui/plate.js'), 'utf8');
  // The undo history is renumbered too, so an undo never brings back a moved Ink number.
  assert.match(plate, /for \(const s of \[\.\.\.state\.past, \.\.\.state\.future\]\) renumber\(s, false\)/);
  assert.match(plate, /st\.inkGrouping = r\.groups\(st\.inkGrouping\)/);
});
