import type { CSSProperties } from 'react';
const paths = {
    home: (
        <>
            <path d='m3 10 9-7 9 7M5 9v11h14V9M9 20v-7h6v7' />
        </>
    ),
    statistics: (
        <>
            <path d='M3 4v16h18M7 16v-4M12 16V7M17 16v-7' />
        </>
    ),
    records: (
        <>
            <path d='M5 3h13v16H5zM8 22h13V6M8 7h7M8 11h7' />
        </>
    ),
    library: (
        <>
            <path d='M3 4h3v15H3zM9 4h3v15H9zM14 5l3-1 4 14-3 1z' />
        </>
    ),
    archive: (
        <>
            <path d='M3 5h18v4H3zM5 9v11h14V9M9 13h6' />
        </>
    ),
    search: (
        <>
            <circle cx='10.5' cy='10.5' r='6.5' />
            <path d='m16 16 5 5' />
        </>
    ),
    plus: <path d='M12 5v14M5 12h14' />,
    chevron: <path d='m9 6 6 6-6 6' />,
    down: <path d='m6 9 6 6 6-6' />,
    sun: (
        <>
            <circle cx='12' cy='12' r='4' />
            <path d='M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19' />
        </>
    ),
    moon: <path d='M20 14A8.5 8.5 0 0 1 10 3a8.5 8.5 0 1 0 10 11Z' />,
    monitor: (
        <>
            <rect x='3' y='4' width='18' height='13' rx='1.5' />
            <path d='M8 21h8M12 17v4' />
        </>
    ),
    book: (
        <>
            <path d='M4 4c3-1 5-1 8 1 3-2 5-2 8-1v15c-3-1-5-1-8 1-3-2-5-2-8-1zM12 5v15' />
        </>
    ),
    list: (
        <>
            <path d='M8 6h13M8 12h13M8 18h13' />
            <circle cx='3.5' cy='6' r='.6' />
            <circle cx='3.5' cy='12' r='.6' />
            <circle cx='3.5' cy='18' r='.6' />
        </>
    ),
    grid: (
        <>
            <rect x='3' y='3' width='7' height='7' rx='.5' />
            <rect x='14' y='3' width='7' height='7' rx='.5' />
            <rect x='3' y='14' width='7' height='7' rx='.5' />
            <rect x='14' y='14' width='7' height='7' rx='.5' />
        </>
    ),
    arrow: <path d='M4 12h15m-6-6 6 6-6 6' />,
    diagonal: <path d='M5 19 19 5M6 5h13v13' />,
    user: (
        <>
            <circle cx='12' cy='8' r='3.7' />
            <path d='M4.5 21v-2a7.5 7.5 0 0 1 15 0v2' />
        </>
    ),
    menu: <path d='M3 6h18M3 12h18M3 18h18' />,
    close: <path d='m6 6 12 12M18 6 6 18' />,
    check: <path d='m4 12 5 5L20 6' />,
    filter: (
        <>
            <path d='M3 6h18M6 12h12M9 18h6' />
        </>
    ),
    sort: (
        <>
            <path d='M6 4v16m-3-4 3 4 3-4M12 5h9M12 10h7M12 15h5' />
        </>
    ),
    note: (
        <>
            <path d='M5 3h14v18H5zM8 8h8M8 12h8M8 16h5' />
        </>
    ),
    pin: (
        <>
            <path d='M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z' />
            <circle cx='12' cy='10' r='2.5' />
        </>
    ),
    logout: (
        <>
            <path d='M10 3H4v18h6M9 12h12m-5-5 5 5-5 5' />
        </>
    ),
};
export type IconName = keyof typeof paths;
export default function Icon({
    name,
    size = 18,
    style,
}: {
    name: IconName;
    size?: number;
    style?: CSSProperties;
}) {
    return (
        <svg
            width={size}
            height={size}
            viewBox='0 0 24 24'
            fill='none'
            stroke='currentColor'
            strokeWidth='1.55'
            strokeLinecap='round'
            strokeLinejoin='round'
            aria-hidden='true'
            style={style}>
            {paths[name]}
        </svg>
    );
}
