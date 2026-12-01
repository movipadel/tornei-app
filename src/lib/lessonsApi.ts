import 'server-only';
import { guardOperatorPermission } from './operatorAuthorization';
import { lessonJson, lessonMutationAllowed } from './lessonsServer';

export async function lessonOperatorRequest(req: Request, action: () => Promise<Response>): Promise<Response> {
  const denied = await guardOperatorPermission('lessons.manage');
  if (denied) return denied;
  if (req.method !== 'GET' && !lessonMutationAllowed(req)) return lessonJson({ error: 'Origine non consentita' }, 403);
  try { return await action(); }
  catch (error) {
    const message = error instanceof Error ? error.message : 'Operazione non riuscita';
    return lessonJson({ error: message }, 400);
  }
}
