import { moduleGuides, type ModuleGuide } from './module-guides';
import { communityGuides } from './module-community';
import { operationGuides } from './module-operations';
import { commerceGuides } from './module-commerce';

export const articles: Record<string, ModuleGuide> = {
  ...moduleGuides,
  ...communityGuides,
  ...operationGuides,
  ...commerceGuides,
};
