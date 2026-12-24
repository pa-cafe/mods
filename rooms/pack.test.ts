import { describe, expect, it } from 'vitest';
import { readRoom, type Room, type RoomFile } from './pack.ts';

const tw = (text: string) => ({ 'zh-TW': text });
const skill = '---\nname: pour\ndescription: Pour slowly.\n---\n\n# Pour\n';

/** The smallest room with one of everything it can bring. Each case below changes one thing about it. */
const room = (): Room => ({
  format: 'pa-cafe-room', version: 1, id: 'brew-room', name: tw('手沖房'), summary: tw('練手沖。'),
  license: { name: 'MIT', url: 'https://example.com/license' }, credits: [{ name: 'Ann', role: 'Author' }],
  roles: [{ id: 'brewer', name: tw('咖啡手'), brief: tw('記下每一杯。'), skills: ['pour'] }],
  skills: ['pour'],
  books: [{ id: 'notes', title: tw('筆記'), summary: tw('怎麼記。'), files: { 'zh-TW': 'books/notes.md' } }],
  prompts: [{ id: 'brew', role: 'brewer', title: tw('沖一杯'), text: tw('幫我記這一杯。') }],
  courses: [],
  connections: [
    { kind: 'mcp', id: 'scale', name: 'Scale', why: tw('讀重量。'), required: false, url: 'https://scale.example.com/mcp' },
    { kind: 'event', id: 'timer', name: 'Timer', why: tw('時間到就通知。'), required: true, recipe: 'recipes/timer.txt' },
  ],
  look: { wall: 'wall-red-brick', furniture: [{ kind: 'table', variant: 'pine', x: 0, z: 1, turn: 0 }] },
});
const folder = (manifest: unknown = room()): RoomFile[] => [
  { path: 'room.json', text: JSON.stringify(manifest) }, { path: 'README.md', text: '# Brew room' },
  { path: 'skills/pour/SKILL.md', text: skill }, { path: 'skills/pour/reference/grind.md', text: 'Medium.' },
  { path: 'books/notes.md', text: '# 筆記' }, { path: 'recipes/timer.txt', text: 'Set a timer.' },
];
const changed = (change: (value: Room) => void) => { const value = room(); change(value); return folder(value); };
const problems = (files: RoomFile[]) => readRoom(files).problems.join('\n');

describe('a room mod', () => {
  it('reads, and comes back with nothing to fix', () => {
    expect(readRoom(folder())).toEqual({ room: room(), problems: [] });
  });

  it.each<[string, object]>([
    ['a permission', { permissions: ['send_message'] }],
    ['a key', { secrets: { SCALE_KEY: 'x' } }],
    ['coffee beans', { reward: { beans: 500 } }],
  ])('has no place for %s', (_, extra) => {
    expect(readRoom(folder({ ...room(), ...extra })).room).toBeNull();
  });

  it('has no place for a key in a connection', () => {
    const value = room();
    expect(readRoom(folder({ ...value, connections: [{ ...value.connections[0], token: 'x' }] })).room).toBeNull();
  });

  it.each<[string, (value: Room) => void]>([
    ['a path that leaves the room', (value) => { value.books[0].files['zh-TW'] = 'books/../../secret.md'; }],
    ['an address that is not https', (value) => { value.connections[0] = { ...value.connections[0], kind: 'mcp', url: 'http://scale.example.com' } as Room['connections'][number]; }],
    ['words that are only spaces', (value) => { value.roles[0].brief = tw('  '); }],
  ])('turns away %s', (_, change) => {
    expect(readRoom(changed(change)).room).toBeNull();
  });

  it.each<[string, (value: Room) => void, string]>([
    ['a role that uses a skill the room lacks', (value) => { value.roles[0].skills = ['roast']; }, 'uses the skill roast'],
    ['a prompt for a role that is not there', (value) => { value.prompts[0].role = 'owner'; }, 'for the role owner'],
    ['a skill with no folder', (value) => { value.skills.push('roast'); }, 'skills/roast/SKILL.md, which is not here'],
    ['a role there twice', (value) => { value.roles.push(value.roles[0]); }, 'role brewer is there twice'],
    ['a recipe that is missing', (value) => { value.connections[1] = { ...value.connections[1], kind: 'event', recipe: 'recipes/gone.txt' } as Room['connections'][number]; }, 'recipes/gone.txt, which is not here'],
    ['a course that is missing', (value) => { value.courses = ['courses/gone.json']; }, 'courses/gone.json, which is not here'],
  ])('names %s', (_, change, said) => {
    expect(problems(changed(change))).toContain(said);
  });

  it.each<[string, RoomFile, string]>([
    ['a file nobody was told about', { path: 'extra.md', text: 'hi' }, 'extra.md is not named'],
    ['a script in a skill', { path: 'skills/pour/run.py', text: 'print(1)' }, 'skills/pour/run.py is not a text file'],
    ['a script under a text name', { path: 'skills/pour/run.txt', text: '#!/bin/sh\n' }, 'skills/pour/run.txt is not a text file'],
  ])('names %s', (_, extra, said) => {
    expect(problems([...folder(), extra])).toContain(said);
  });

  it('does not let a skill give itself tools', () => {
    const files = folder().map((entry) => entry.path === 'skills/pour/SKILL.md' ? { ...entry, text: skill.replace('---\n\n', 'allowed-tools: Bash\n---\n\n') } : entry);
    expect(problems(files)).toContain('sets allowed-tools');
  });

  it('checks a course by the course contract', () => {
    expect(problems([...changed((value) => { value.courses = ['courses/first.json']; }), { path: 'courses/first.json', text: '{}' }])).toContain('courses/first.json');
  });

  it('says so when there is no room.json, or it is not JSON', () => {
    expect(problems([])).toContain('no room.json');
    expect(problems([{ path: 'room.json', text: '{' }])).toContain('not JSON');
  });
});
