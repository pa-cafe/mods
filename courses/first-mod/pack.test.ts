import { expect, it } from 'vitest';
import { courseProblems, parseCourse } from '../pack.ts';
import raw from './pack.json' with { type: 'json' };

it('“Your first mod” is a pack the cafe accepts', () => {
  const course = parseCourse(raw);
  expect(courseProblems(course)).toEqual([]);
  expect(course.units.flatMap(unit => unit.task ? [unit.task.check] : [])).toEqual(['owner-task-completed']);
});
