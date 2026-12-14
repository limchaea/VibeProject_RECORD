import Icon from './Icon';
import { sectionLabels, type Section, type Workspace } from '../types';
interface Props {
    section: Section;
    navigate: (v: Section) => void;
    user?: Workspace['user'];
    account: () => void;
    menuOpen: boolean;
    close: () => void;
}
export default function Sidebar({ section, navigate, user, account, menuOpen, close }: Props) {
    return (
        <>
            {menuOpen && <button className='navBackdrop' onClick={close} aria-label='메뉴 닫기' />}
            <aside className={`sideRail ${menuOpen ? 'railOpen' : ''}`} aria-label='서재 탐색'>
                <div className='brandBlock'>
                    <button
                        className='wordmark'
                        onClick={() => navigate('library')}
                        aria-label='re:cord. 내 서재'>
                        re:cord.
                    </button>
                    <div className='brandTagline'>A Personal Reading Archive</div>
                </div>
                <div className='vinylZone'>
                    <div className='vinylStage'>
                        <img
                            className='vinylDisc'
                            alt='촘촘한 동심원 홈에 빛이 비치는 짙은 청록빛 바이닐 레코드'
                            src={`${import.meta.env.BASE_URL}artwork/vinyl.png`}
                        />
                    </div>
                    <div className='vinylCaption'>
                        <span className='vinylTick' />
                        VOL. 01 — FIELD NOTES
                    </div>
                    <p className='vinylName'>Midnight Blue Vinyl</p>
                    <div className='vinylMeta'>
                        SIDE A <span>/</span> 33⅓ RPM
                    </div>
                </div>
                <nav className='primaryNav' aria-label='주 메뉴'>
                    <div className='eyebrow navLabel'>
                        <span>SIDE A</span>
                        <span>/</span>
                        <span>INDEX</span>
                    </div>
                    {(Object.keys(sectionLabels) as Section[]).map((s, i) => (
                        <button
                            key={s}
                            className={`navItem ${s === section ? 'navActive' : ''}`}
                            aria-current={s === section ? 'page' : undefined}
                            onClick={() => navigate(s)}>
                            <span className='navCounter'>0{i + 1}</span>
                            <span className='navTitle'>{sectionLabels[s]}</span>
                            <span className='navDot' aria-hidden='true' />
                        </button>
                    ))}
                </nav>
                <button className='accountButton' onClick={account}>
                    <span className='userAvatar'>
                        <Icon name='user' size={18} />
                    </span>
                    <span className='accountCopy'>
                        <strong>{user?.isGuest ? '게스트 서재' : user?.name || '내 서재'}</strong>
                        <small>
                            {user?.isGuest ? '샘플 컬렉션 · 로그인' : '개인 아카이브 · 계정'}
                        </small>
                    </span>
                    <Icon name='chevron' size={14} />
                </button>
            </aside>
        </>
    );
}
