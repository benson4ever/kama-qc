/* Makes "create" requests safe to repeat. The phone sends a unique key with each
   one; if the connection drops and it tries again, the server returns the first
   answer instead of creating a second report or photo (see middleware/once.js). */
exports.shorthands = undefined;

exports.up = (pgm) => {
  pgm.createTable('request_keys', {
    user_id: { type: 'uuid', notNull: true, references: 'users', onDelete: 'CASCADE' },
    key: { type: 'text', notNull: true },
    response: { type: 'jsonb' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  }, { ifNotExists: true, constraints: { primaryKey: ['user_id', 'key'] } });
  pgm.createIndex('request_keys', 'created_at', { ifNotExists: true });
};

exports.down = false;
