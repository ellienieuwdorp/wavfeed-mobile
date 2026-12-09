/**
 * Fewer messages to React Native's native Animated driver: each native `setValue` reruns the whole animated graph and
 * echoes an update to every JS listener, even for the value it already holds, and each JS listener on a native node
 * draws one of those echoes per update. `sharedBy` keeps one subscription per key for any number of holders, and
 * `setOnChange` drops a set equal to the last one.
 */

/**
 * The first holder of a key attaches, with its `context`, and the last to let go detaches; a different key attaches on
 * its own.
 */
export function sharedBy<K, C>(attach: (key: K, context: C) => () => void): (key: K, context: C) => () => void {
  const held = new Map<K, { holders: number; detach: () => void }>();
  return (key, context) => {
    let hold = held.get(key);
    if (!hold) {
      hold = { holders: 0, detach: attach(key, context) };
      held.set(key, hold);
    }
    const mine = hold;
    mine.holders += 1;
    return () => {
      mine.holders -= 1;
      if (mine.holders > 0) return;
      held.delete(key);
      mine.detach();
    };
  };
}

/** A setter for `target` that skips a value equal to the last one set, `initial` until the first. */
export function setOnChange(target: { setValue: (value: number) => void }, initial: number): (value: number) => void {
  let last = initial;
  return (value) => {
    if (value === last) return;
    last = value;
    target.setValue(value);
  };
}
