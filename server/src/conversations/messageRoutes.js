const express = require('express');
const { requireAuth } = require('../middleware/requireAuth');
const { parseId } = require('../utils/parseId');
const { changeMessage } = require('./messageService');

// FR-MSG-07: edit or delete one of your own messages.
//   PATCH  /api/messages/:id   body: { body }
//   DELETE /api/messages/:id
const router = express.Router();
router.use(requireAuth);

function handle(action) {
  return async (req, res, next) => {
    try {
      const result = await changeMessage({
        user: req.user,
        messageId: parseId(req.params.id),
        action,
        body: req.body?.body,
        io: req.app.get('io'),
      });
      if (result.error) {
        const { status, ...rest } = result;
        return res.status(status).json(rest);
      }
      return res.json({ message: result.message });
    } catch (err) {
      return next(err);
    }
  };
}

router.patch('/:id', handle('edit'));
router.delete('/:id', handle('delete'));

module.exports = router;
