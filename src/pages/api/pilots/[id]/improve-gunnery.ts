/**
 * POST /api/pilots/[id]/improve-gunnery - Spend experience on one step of gunnery
 */

import { improveSkillRoute } from '@/api-routes/improveSkillRoute';

export default improveSkillRoute('gunnery');
