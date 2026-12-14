import type { ReactNode } from 'react';

export default function HomeSectionHeading({
    index,
    title,
    id,
    children,
}: {
    index: string;
    title: string;
    id: string;
    children: ReactNode;
}) {
    return (
        <div className='homeSectionLabel'>
            <span className='homeSectionIndex'>{index}</span>
            <span className='homeSectionSlash'>/</span>
            <h2 id={id} className='homeSectionTitle'>{title}</h2>
            {children}
        </div>
    );
}
