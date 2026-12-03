import { onWake } from './wakes';

onWake(async (signal) => {
  const { keepUp } = await import('./keepUp');
  await keepUp(signal);
});
