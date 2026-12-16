const router = require('express').Router();
const multer = require('multer');
const { asyncHandler } = require('../middleware/error');
const { requireAuth } = require('../middleware/auth');
const { once } = require('../middleware/once');
const c = require('../controllers/inspectionsController');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

router.use(requireAuth);
router.get('/', asyncHandler(c.list));
router.get('/:id', asyncHandler(c.getOne));
router.post('/', once(c.create));
router.patch('/:id', asyncHandler(c.update));
router.delete('/:id', asyncHandler(c.remove));

router.post('/:id/photos', upload.single('photo'), once(c.addPhoto));
router.patch('/:id/photos/:photoId', asyncHandler(c.updatePhoto));
router.delete('/:id/photos/:photoId', asyncHandler(c.deletePhoto));

router.post('/:id/products', once(c.addProduct));
router.patch('/:id/products/:productId', asyncHandler(c.updateProduct));
router.delete('/:id/products/:productId', asyncHandler(c.removeProduct));

router.post('/:id/issues', once(c.addIssue));
router.patch('/:id/issues/:issueId', asyncHandler(c.updateIssue));
router.delete('/:id/issues/:issueId', asyncHandler(c.removeIssue));
router.post('/:id/issues/:issueId/photos', upload.single('photo'), once(c.addIssuePhoto));
router.patch('/:id/issues/:issueId/photos/:photoId', asyncHandler(c.updateIssuePhoto));
router.delete('/:id/issues/:issueId/photos/:photoId', asyncHandler(c.deleteIssuePhoto));

module.exports = router;
