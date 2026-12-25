import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { reviewDataMod } from '../review/check.ts';
import { readRoom } from '../rooms/pack.ts';
import { readMod } from './review.ts';

const root = join(import.meta.dirname, '..'), examples = join(root, 'rooms/examples');

describe.each(readdirSync(examples))('the example room %s', async (name) => {
  const { files } = await readMod(join(examples, name)), { room } = readRoom(files);
  it('has nothing to fix', () => { expect(reviewDataMod('room', files).problems).toEqual([]); expect(room?.id).toBe(name); });
  it('names cafe recipes that exist', () => {
    for (const connection of room!.connections) if (connection.kind === 'event' && connection.recipe.startsWith('cafe:')) {
      expect(existsSync(join(root, 'recipes/automation', connection.recipe.slice('cafe:'.length)))).toBe(true);
    }
  });
});
