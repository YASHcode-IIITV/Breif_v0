const { z } = require('zod');
const config = require('./config');

const message = z.string().trim().min(1, 'Message is required.').max(config.maxMessageLength, `Message must be at most ${config.maxMessageLength} characters.`);

const taskSchema = z.object({ text: z.string().trim().min(1).max(1000), done: z.boolean().default(false) });

const briefFields = {
  title: z.string().trim().min(1).max(200),
  message,
  overview: z.string().max(30000),
  requirements: z.string().max(30000),
  openPoints: z.string().max(30000),
  exclusions: z.string().max(30000),
  tasks: z.array(taskSchema).max(200),
  analysis: z.object({}).passthrough(),
};

/** Express middleware: validates req.body against a zod schema and replaces it with the parsed value. */
const validate = schema => (req, res, next) => {
  const result = schema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({
      error: 'Validation failed.',
      details: result.error.issues.map(i => ({ field: i.path.join('.'), message: i.message })),
    });
  }
  req.body = result.data;
  next();
};

module.exports = {
  validate,
  analyzeBody: z.object({ message }),
  registerBody: z.object({
    email: z.string().trim().toLowerCase().email('Enter a valid email.').max(254),
    password: z.string().min(8, 'Password must be at least 8 characters.').max(72, 'Password must be at most 72 characters.'),
    name: z.string().trim().max(100).optional().default(''),
  }),
  loginBody: z.object({ email: z.string().trim().toLowerCase().email().max(254), password: z.string().min(1).max(72) }),
  // Create: only `message` is required; the server fills in the rest from its analyzer.
  createBriefBody: z.object({ message }).extend(Object.fromEntries(Object.entries(briefFields).filter(([k]) => k !== 'message').map(([k, v]) => [k, v.optional()]))),
  updateBriefBody: z.object(Object.fromEntries(Object.entries(briefFields).map(([k, v]) => [k, v.optional()]))).refine(o => Object.keys(o).length > 0, 'Provide at least one field to update.'),
};
