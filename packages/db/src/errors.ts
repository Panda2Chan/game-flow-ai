export class RepositoryError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class RepositoryConflictError extends RepositoryError {}

export class RepositoryNotFoundError extends RepositoryError {}

export class RepositoryValidationError extends RepositoryError {}
