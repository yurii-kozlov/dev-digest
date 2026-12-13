/** An expected, user-actionable failure: the message is shown to the model as the tool error. */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserError';
  }
}
