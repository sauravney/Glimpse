import type { ContentCommand } from '../lib/messages';

type Listener = (command: ContentCommand) => void;

/**
 * Hands background commands to the React app. The runtime listener is
 * registered synchronously at injection time (the background sends a command
 * immediately after injecting us), but React mounts asynchronously, so
 * commands that arrive first are queued until the app subscribes.
 */
let listener: Listener | null = null;
const queue: ContentCommand[] = [];

export const commandBus = {
  emit(command: ContentCommand) {
    if (listener) listener(command);
    else queue.push(command);
  },
  subscribe(next: Listener): () => void {
    listener = next;
    for (const command of queue.splice(0)) next(command);
    return () => {
      if (listener === next) listener = null;
    };
  },
};
