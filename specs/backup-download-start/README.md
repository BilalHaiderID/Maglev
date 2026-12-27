# Start a restored link

`Downloads::resume` reports a start when a paused row joins the queue or when its first link check loses the hold requested by its add. Another Resume while that row is already free to run gets no start. A storage hold stays retryable. An existing-file choice, error or wait for a link requires its own action. A missing row reports `NOT_FOUND`.

The negative configuration treats a successful no-op as a start.
