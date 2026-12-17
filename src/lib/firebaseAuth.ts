import { initializeApp } from 'firebase/app';
import {
    browserLocalPersistence, getAuth, GoogleAuthProvider, setPersistence,
    signInWithEmailAndPassword, createUserWithEmailAndPassword, signInWithPopup,
    signOut, updateProfile,
} from 'firebase/auth';

const config = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
};
export const firebaseAuth = config.apiKey && config.authDomain && config.projectId && config.appId
    ? getAuth(initializeApp(config)) : null;
const persistence = firebaseAuth
    ? setPersistence(firebaseAuth, browserLocalPersistence).catch(() => undefined)
    : Promise.resolve();

function requireAuth() {
    if (!firebaseAuth) throw new Error('Firebase 인증 설정을 확인해 주세요.');
    return firebaseAuth;
}
export async function emailSignIn(email: string, password: string, signup: boolean, name?: string) {
    await persistence;
    const auth = requireAuth();
    const result = signup
        ? await createUserWithEmailAndPassword(auth, email, password)
        : await signInWithEmailAndPassword(auth, email, password);
    if (signup && name) await updateProfile(result.user, { displayName: name });
}
export async function googleSignIn() {
    await persistence;
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await signInWithPopup(requireAuth(), provider);
}
export async function firebaseSignOut() {
    await signOut(requireAuth());
}
export function authMessage(error: unknown) {
    const code = (error as { code?: string })?.code;
    if (code === 'auth/email-already-in-use') return '이미 가입한 이메일입니다.';
    if (['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found'].includes(code ?? ''))
        return '이메일 또는 비밀번호를 다시 확인해 주세요.';
    if (code === 'auth/weak-password') return '비밀번호는 8자 이상이어야 해요.';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request')
        return 'Google 로그인이 취소됐어요.';
    if (code === 'auth/popup-blocked') return '브라우저에서 팝업을 허용한 후 다시 시도해 주세요.';
    if (code === 'auth/account-exists-with-different-credential' || code === 'auth/credential-already-in-use')
        return '다른 로그인 방식에 연결된 계정입니다. 기존에 사용한 방식으로 로그인해 주세요.';
    if (code === 'auth/operation-not-allowed') return 'Firebase에서 해당 로그인 방식이 활성화되어 있는지 확인해 주세요.';
    if (code === 'auth/unauthorized-domain') return 'Firebase 승인 도메인 설정을 확인해 주세요.';
    return '인증을 완료하지 못했어요. 연결 및 Firebase 설정을 확인해 주세요.';
}
