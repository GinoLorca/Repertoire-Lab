// Folders in two levels — src/lib/folderTree.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SUB_SEP, splitFolder, joinFolder, topOf, subOf, normalFolder, cleanFolderName, inScope, folderTree, nodeItems,
  findNode, drillsInScope, moveFolder, moveFolderInOrder, arrangeInOrder, arrangeItems, suggestHome,
} from '../src/lib/folderTree.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const pos = (id, folder, extra = {}) => ({ id, name: id, fen: START, ...(folder ? { folder } : {}), ...extra });
const drill = (id, folder, moves, extra = {}) => pos(id, folder, { drill: { side: 'white', moves, notes: {} }, ...extra });
const ids = (items) => items.map((p) => p.id);
const ITAL = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'];
const FRIED = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'd5'];

test('a sub-folder is its folder’s name, “ › ”, and its own', () => {
  assert.equal(SUB_SEP, ' › ');
  assert.deepEqual(splitFolder('Italian › Fried Liver'), ['Italian', 'Fried Liver']);
  assert.deepEqual(splitFolder('Italian›Fried Liver'), ['Italian', 'Fried Liver']);
  assert.deepEqual(splitFolder('Italian'), ['Italian', '']);
  assert.deepEqual(splitFolder(''), ['', '']);
  assert.deepEqual(splitFolder(undefined), ['', '']);
  // two levels: a second separator is part of the sub-folder's name
  assert.deepEqual(splitFolder('A › B › C'), ['A', 'B › C']);
  assert.equal(joinFolder('Italian', 'Fried Liver'), 'Italian › Fried Liver');
  assert.equal(joinFolder('Italian', ''), 'Italian');
  assert.equal(joinFolder('', 'x'), '');
  assert.equal(topOf('Italian › Greek Gift'), 'Italian');
  assert.equal(subOf('Italian › Greek Gift'), 'Greek Gift');
  assert.equal(normalFolder(' Italian›Greek Gift '), 'Italian › Greek Gift');
  assert.equal(cleanFolderName('  Black ›  vs 1.d4 '), 'Black - vs 1.d4');
});

test('in scope: a folder holds its sub-folders; a sub-folder only itself', () => {
  assert.ok(inScope('Italian', 'Italian'));
  assert.ok(inScope('Italian › Fried Liver', 'Italian'));
  assert.ok(!inScope('Italian', 'Italian › Fried Liver'));
  assert.ok(inScope('Italian › Fried Liver', 'Italian › Fried Liver'));
  assert.ok(!inScope('Italian › Greek Gift', 'Italian › Fried Liver'));
  assert.ok(!inScope('Italians', 'Italian'));
  assert.ok(inScope('', ''));
  assert.ok(!inScope('Italian', ''));
});

test('the tree: folders A–Z until arranged; a folder’s own positions, then its sub-folders; no folder last', () => {
  const list = [
    drill('fr', 'Italian › Fried Liver', FRIED),
    pos('loose'),
    drill('main', 'Italian', ITAL),
    drill('gg', 'Italian › Greek Gift', ITAL),
    drill('d5', 'Black › vs 1.d4', ['d4', 'd5']),
    pos('k', 'Black'),
    drill('main2', 'Italian', ITAL),
  ];
  const tree = folderTree(list);
  assert.deepEqual(tree.map((t) => t.folder), ['Black', 'Italian', '']);
  const ital = tree[1];
  assert.deepEqual(ids(ital.items), ['main', 'main2']);
  assert.deepEqual(ital.subs.map((s) => s.name), ['Fried Liver', 'Greek Gift']);
  assert.equal(ital.subs[0].folder, 'Italian › Fried Liver');
  assert.deepEqual(ids(nodeItems(ital)), ['main', 'main2', 'fr', 'gg']);
  assert.deepEqual(ids(tree[2].items), ['loose']);
  // arranged: Italian first; its sub-folders Greek Gift, then Fried Liver
  const arranged = folderTree(list, ['Italian', 'Italian › Greek Gift']);
  assert.deepEqual(arranged.map((t) => t.folder), ['Italian', 'Black', '']);
  assert.deepEqual(arranged[0].subs.map((s) => s.name), ['Greek Gift', 'Fried Liver']);
  // a folder with only sub-folders (nothing of its own) is still a folder
  const onlySubs = folderTree([drill('x', 'Black › vs 1.e4', ['e4', 'c6'])]);
  assert.deepEqual(onlySubs.map((t) => [t.folder, t.items.length, t.subs.length]), [['Black', 0, 1]]);
  // numbers as numbers
  assert.deepEqual(folderTree([pos('a', 'Lesson 10'), pos('b', 'Lesson 2')]).map((t) => t.folder), ['Lesson 2', 'Lesson 10']);
  assert.equal(findNode(tree, 'Italian › Greek Gift').name, 'Greek Gift');
  assert.equal(findNode(tree, 'Nope'), null);
  assert.deepEqual(folderTree([]), []);
});

test('Play all: the drills of a folder and its sub-folders, in order; one owner’s', () => {
  const list = [
    drill('fr', 'Italian › Fried Liver', FRIED),
    drill('main', 'Italian', ITAL),
    pos('notdrill', 'Italian'),
    drill('gg', 'Italian › Greek Gift', ITAL),
    drill('wavy', 'Italian', ITAL, { ownerId: 'wavy' }),
  ];
  assert.deepEqual(ids(drillsInScope(list, null, 'Italian')), ['main', 'fr', 'gg']);
  assert.deepEqual(ids(drillsInScope(list, null, 'Italian', ['Italian › Greek Gift'])), ['main', 'gg', 'fr']);
  assert.deepEqual(ids(drillsInScope(list, null, 'Italian › Fried Liver')), ['fr']);
  assert.deepEqual(ids(drillsInScope(list, 'wavy', 'Italian')), ['wavy']);
  assert.deepEqual(drillsInScope(list, null, 'Nope'), []);
});

test('a folder renamed or moved takes its sub-folders; one owner’s only; never a third level', () => {
  const list = [
    pos('a', 'Italian'), pos('b', 'Italian › Fried Liver'), pos('c', 'Black'), pos('w', 'Italian', { ownerId: 'wavy' }),
  ];
  const renamed = moveFolder(list, 'Italian', 'Giuoco Piano', null, 5);
  assert.deepEqual(renamed.map((p) => p.folder), ['Giuoco Piano', 'Giuoco Piano › Fried Liver', 'Black', 'Italian']);
  assert.equal(renamed[0].updatedAt, 5);
  assert.equal(renamed[2], list[2], 'untouched: the same object');
  // a sub-folder moved to another folder
  const moved = moveFolder(list, 'Italian › Fried Liver', 'Open games › Fried Liver', null, 5);
  assert.equal(moved[1].folder, 'Open games › Fried Liver');
  // a sub-folder made a folder of its own
  assert.equal(moveFolder(list, 'Italian › Fried Liver', 'Fried Liver')[1].folder, 'Fried Liver');
  // a folder with no sub-folders moved into another
  assert.equal(moveFolder(list, 'Black', 'Openings › Black')[2].folder, 'Openings › Black');
  // …but not one with sub-folders, nor into itself
  assert.equal(moveFolder(list, 'Italian', 'Openings › Italian'), list);
  const one = [pos('a', 'Black')];
  assert.equal(moveFolder(one, 'Black', 'Black › Old'), one, 'a folder into itself');
  assert.equal(moveFolder(list, 'Italian', 'Italian'), list);
  assert.equal(moveFolder(list, '', 'x'), list);
});

test('a folder renamed keeps its place in the order, and its sub-folders theirs', () => {
  const order = ['Italian', 'Italian › Greek Gift', 'Black'];
  assert.deepEqual(moveFolderInOrder(order, 'Italian', 'Giuoco'), ['Giuoco', 'Giuoco › Greek Gift', 'Black']);
  assert.deepEqual(moveFolderInOrder(order, 'Italian › Greek Gift', 'Italian › Bishop sac'), ['Italian', 'Italian › Bishop sac', 'Black']);
  assert.deepEqual(moveFolderInOrder(order, 'Black', 'Italian'), ['Italian', 'Italian › Greek Gift'], 'renamed onto one that’s there: one folder');
  assert.deepEqual(arrangeInOrder(order, ['Black', 'Italian']), ['Black', 'Italian', 'Italian › Greek Gift']);
  assert.deepEqual(arrangeInOrder(order, ['Italian › Fried Liver', 'Italian › Greek Gift']), ['Italian › Fried Liver', 'Italian › Greek Gift', 'Italian', 'Black']);
});

test('a folder’s positions arranged by hand, each into a place one of them had', () => {
  const list = [pos('a', 'X'), pos('z', 'Y'), pos('b', 'X'), pos('c', 'X')];
  assert.deepEqual(ids(arrangeItems(list, ['c', 'a', 'b'])), ['c', 'z', 'a', 'b']);
  assert.equal(arrangeItems(list, ['c', 'nope']), list, 'one that isn’t there: nothing moves');
});

test('where a new drill goes: the drill it shares the most opening moves with, and a name from where it leaves it', () => {
  const label = (ply, san) => `${Math.floor(ply / 2) + 1}${ply % 2 ? '…' : '.'}${san}`;
  const list = [
    drill('main', 'Italian › Main line', ITAL),
    drill('d5', 'Black › vs 1.d4', ['d4', 'd5', 'c4', 'e6']),
    drill('w', 'Italian', ITAL, { ownerId: 'wavy' }),
  ];
  const s = suggestHome(list, null, START, FRIED, label);
  assert.equal(s.folder, 'Italian › Main line');
  assert.equal(s.shared, 5);
  assert.equal(s.name, '3…Nf6 4.Ng5');
  // too little in common, another start, or nothing yet: no suggestion
  assert.equal(suggestHome(list, null, START, ['e4', 'c5', 'Nf3'], label), null);
  assert.equal(suggestHome(list, null, '8/8/8/8/8/8/8/K6k w - - 0 1', FRIED, label), null);
  assert.equal(suggestHome([], null, START, FRIED, label), null);
  // only that owner's drills
  assert.equal(suggestHome(list, 'wavy', START, FRIED, label).folder, 'Italian');
  // the same line again: same folder, no name to suggest beyond its end
  assert.equal(suggestHome(list, null, START, ITAL, label).folder, 'Italian › Main line');
});
