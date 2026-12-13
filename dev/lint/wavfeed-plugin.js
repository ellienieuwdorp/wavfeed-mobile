// House rules for type casts and module boundaries.
const RE_EXPORT = 'No re-exports. Import from the module that defines the symbol.';

export default {
  meta: { name: 'wavfeed' },
  rules: {
    'no-double-cast': {
      create: (context) => ({
        TSAsExpression(node) {
          if (node.expression.type === 'TSAsExpression' && node.expression.typeAnnotation.type === 'TSUnknownKeyword')
            context.report({ node, message: 'as unknown as T hides a type error. Parse the value (asRecord in src/domain/wire.ts, a schema) or fix the type at its source.' });
        },
      }),
    },
    'no-re-export': {
      create: (context) => ({
        ExportAllDeclaration(node) {
          context.report({ node, message: RE_EXPORT });
        },
        ExportNamedDeclaration(node) {
          if (node.source) context.report({ node, message: RE_EXPORT });
        },
      }),
    },
  },
};
