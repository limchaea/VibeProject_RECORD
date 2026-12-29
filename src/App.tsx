import { lazy, Suspense, useEffect, useState } from 'react';
import Sidebar from './components/Sidebar';
import ThemeControl from './components/ThemeControl';
const Library = lazy(() => import('./pages/library/LibraryPage'));
const Archive = lazy(() => import('./pages/archive/ArchivePage'));
const Home = lazy(() => import('./pages/home/HomePage'));
const Records = lazy(() => import('./pages/records/RecordsPage'));
const Statistics = lazy(() => import('./pages/statistics/StatisticsPage'));
const BookCoverCalendar = lazy(() => import('./pages/calendar/CalendarPage'));
import Icon from './components/Icon';
const WorkspaceDialog = lazy(() => import('./components/WorkspaceDialog'));
import { useWorkspace } from './lib/useWorkspace';
import { authMessage, firebaseAuth, firebaseSignOut } from './lib/firebaseAuth';
import { useTheme } from './lib/useTheme';
import { sectionLabels, type Dialog, type Section } from './types';
import './index.css';
function currentSection(): Section {
    const route = window.location.hash.slice(1);
    return Object.prototype.hasOwnProperty.call(sectionLabels, route)
        ? (route as Section)
        : 'library';
}
export default function App() {
    const { data, error, refresh } = useWorkspace();
    const [section, setSection] = useState<Section>(currentSection);
    const [dialog, setDialog] = useState<Dialog>(null);
    const [menuOpen, setMenuOpen] = useState(false);
    const [signOutError, setSignOutError] = useState('');
    const { dark, theme, choose, busy, message } = useTheme(data);
    const sectionName = sectionLabels[section];
    useEffect(() => {
        setDialog(null);
        setMenuOpen(false);
    }, [data?.user.id]);
    useEffect(() => {
        const follow = () => {
            setSection(currentSection());
            setMenuOpen(false);
            setDialog(null);
            window.scrollTo(0, 0);
        };
        window.addEventListener('hashchange', follow);
        return () => window.removeEventListener('hashchange', follow);
    }, []);
    useEffect(() => {
        const closeMenu = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setMenuOpen(false);
        };
        window.addEventListener('keydown', closeMenu);
        return () => window.removeEventListener('keydown', closeMenu);
    }, []);
    function navigate(next: Section) {
        if (window.location.hash !== `#${next}`) window.location.hash = next;
        setSection(next);
        setMenuOpen(false);
        window.scrollTo(0, 0);
    }
    return (
        <div className='archiveShell'>
            <a
                className='skipLink'
                href='#mainContent'
                onClick={(event) => {
                    event.preventDefault();
                    document.getElementById('mainContent')?.focus();
                }}>
                본문으로 바로가기
            </a>
            <div className='recordStage' aria-hidden='true'>
                <div className='recordRotor'>
                    <img
                        className='recordDisc'
                        src={`${import.meta.env.BASE_URL}artwork/vinyl.png`}
                        alt=''
                    />
                </div>
            </div>
            <Sidebar
                section={section}
                navigate={navigate}
                user={data?.user}
                menuOpen={menuOpen}
                close={() => setMenuOpen(false)}
                account={() => {
                    setMenuOpen(false);
                    setDialog({ type: 'auth' });
                }}
            />
            <div className='contentShell'>
                <header className='topBar'>
                    <button
                        className='topBrand'
                        onClick={() => navigate('library')}
                        aria-label='re:cord. 내 서재'>
                        <span className='topBrandMark'>re:cord.</span>
                        <span className='topBrandTagline'>A Personal Reading Archive</span>
                    </button>
                    <div className='breadcrumb'>
                        <button
                            className='mobileMenu'
                            aria-label='서재 메뉴 열기'
                            aria-expanded={menuOpen}
                            onClick={() => setMenuOpen(true)}>
                            <Icon name='menu' size={19} />
                        </button>
                        <span className='breadcrumbIcon'>
                            <Icon name='archive' size={14} />
                        </span>
                        <span>Workspace</span>
                        <span className='breadcrumbSlash'>/</span>
                        <strong>{sectionName}</strong>
                    </div>
                    <div className='themeArea'>
                        <span className='themeName'>{dark ? 'Dark mode' : 'Light mode'}</span>
                        <ThemeControl
                            dark={dark}
                            disabled={busy || !data}
                            onToggle={() => choose(dark ? 'light' : 'dark')}
                        />
                    </div>
                </header>
                <main id='mainContent' className='mainContent' tabIndex={-1}>
                    {error && (
                        <div className='noticePanel' role='alert'>
                            {error}
                            <button onClick={() => refresh().catch(() => {})}>다시 불러오기</button>
                            {firebaseAuth?.currentUser && (
                                <button onClick={() => {
                                    setSignOutError('');
                                    void firebaseSignOut().catch(cause => setSignOutError(authMessage(cause)));
                                }}>로그아웃</button>
                            )}
                            {signOutError && <span>{signOutError}</span>}
                        </div>
                    )}
                    <Suspense fallback={<div className='loadingPanel' role='status'>페이지를 불러오고 있어요…</div>}>
                    {data && section === 'library' && (
                        <Library
                            data={data}
                            onDialog={setDialog}
                            refresh={refresh}
                        />
                    )}
                    {data && section === 'home' && (
                        <Home data={data} onDialog={setDialog} onNavigate={navigate} />
                    )}
                    {data && section === 'records' && (
                        <Records data={data} onDialog={setDialog} onNavigate={navigate} />
                    )}
                    {data && section === 'archive' && <Archive data={data} onDialog={setDialog} />}
                    {data && section === 'statistics' && (
                        <Statistics data={data} onDialog={setDialog} />
                    )}
                    {data && section === 'calendar' && (
                        <BookCoverCalendar data={data} onDialog={setDialog} />
                    )}
                    </Suspense>
                    {!data && !error && (
                        <div className='loadingPanel' role='status'>
                            서재를 펼치고 있어요…
                        </div>
                    )}
                    {data && (
                        <footer className='pageFooter'>
                            <span className='footerBrand'>re:cord.</span>
                            <span>A PERSONAL READING ARCHIVE</span>
                            <button
                                className='systemButton'
                                disabled={busy}
                                aria-pressed={theme === 'system'}
                                onClick={() =>
                                    choose(
                                        theme === 'system' ? (dark ? 'dark' : 'light') : 'system',
                                    )
                                }
                                title='기기의 색상 모드와 동기화'>
                                <Icon name='monitor' size={12} />
                                시스템 테마 {theme === 'system' ? '켜짐' : '꺼짐'}
                            </button>
                        </footer>
                    )}
                </main>
            </div>
            <span role='status' className={message.includes('못했') ? 'themeError' : 'srOnly'}>
                {message}
            </span>
            {data && dialog && (
                <Suspense fallback={null}>
                    <WorkspaceDialog
                        data={data}
                        dialog={dialog}
                        onDialog={setDialog}
                        onClose={() => setDialog(null)}
                        refresh={refresh}
                    />
                </Suspense>
            )}
        </div>
    );
}
