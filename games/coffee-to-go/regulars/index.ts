// The people who come to the window. A regular is one module in this folder; adding one is adding a file and a name
// in the list below.
import { claude } from './claude.ts';
import { grok } from './grok.ts';
import { muse } from './muse.ts';
import type { Regular } from './regular.ts';

const listed = [claude, muse, grok] as const;
export type RegularId = (typeof listed)[number]['id'];
export const regulars: readonly (Regular & { readonly id: RegularId })[] = listed;
export const regularOf = (id: RegularId) => regulars.find(regular => regular.id === id)!;
