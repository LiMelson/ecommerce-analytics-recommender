import { inject, provide } from 'vue';

const key = Symbol('workspace');

export const provideWorkspace = (workspace) => provide(key, workspace);
export const useWorkspace = () => inject(key);
