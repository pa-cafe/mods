import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readRoom } from '../rooms/pack.ts';

const root = join(import.meta.dirname, '..'), examples = join(root, 'rooms/examples');
const filesIn = (folder: string) => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name)).map((path) => ({ path: relative(folder, path).split(sep).join('/'), text: readFileSync(path, 'utf8') }));

describe.each(readdirSync(examples))('the example room %s', (name) => {
  const { room, problems } = readRoom(filesIn(join(examples, name)));
  it('has nothing to fix', () => { expect(problems).toEqual([]); expect(room?.id).toBe(name); });
  it('names cafe recipes that exist', () => {
    for (const connection of room!.connections) if (connection.kind === 'event' && connection.recipe.startsWith('cafe:')) {
      expect(existsSync(join(root, 'recipes/automation', connection.recipe.slice('cafe:'.length)))).toBe(true);
    }
  });
});
