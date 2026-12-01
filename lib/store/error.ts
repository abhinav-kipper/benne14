// What a store says when it refuses: a message for the person and the HTTP status that goes with it.
export class StoreError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
