// Bundle inputs use Expo's documented process.env.EXPO_PUBLIC_NAME form. Node scripts can forward the environment.
export default {
  meta: { name: 'bundle' },
  rules: {
    'static-env': {
      create: (context) => ({
        MemberExpression(node) {
          if (node.object.type !== 'Identifier' || node.object.name !== 'process') return;
          if ((node.computed ? node.property.value : node.property.name) !== 'env') return;
          const parent = node.parent;
          if (parent.type === 'MemberExpression' && parent.object === node && !parent.computed && !node.computed) return;
          if (parent.type !== 'MemberExpression' && parent.type !== 'VariableDeclarator' && parent.type !== 'AssignmentExpression') return;
          context.report({ node, message: 'Read bundle values directly as process.env.EXPO_PUBLIC_NAME. Avoid aliases, destructuring and computed access.' });
        },
      }),
    },
  },
};
