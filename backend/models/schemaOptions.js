export function createSchemaOptions() {
  const transform = (_document, value) => {
    value.id = value._id.toString();
    delete value._id;
    delete value.__v;
    delete value.owner;
    return value;
  };

  return {
    timestamps: true,
    toJSON: { transform },
    toObject: { transform },
  };
}
