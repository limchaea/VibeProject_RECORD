import { firebaseAuth } from './firebaseAuth';

export async function api(path: string, init?: RequestInit) {
    const headers = new Headers(init?.headers);
    const user = firebaseAuth?.currentUser;
    if (user) headers.set('Authorization', 'Bearer ' + await user.getIdToken());
    return fetch(import.meta.env.BASE_URL + 'api/' + path.replace(/^\/+/, ''), { ...init, headers });
}
