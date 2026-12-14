export type ReadingMetric = { label: string; value: number; unit: string; note: string };

export default function ReadingMetrics({ metrics, label }: { metrics: ReadingMetric[]; label: string }) {
    return (
        <dl className='readingMetrics' aria-label={`${label} 기록 집계`}>
            {metrics.map((metric) => (
                <div key={metric.label}>
                    <dt>{metric.label}</dt>
                    <dd>
                        <strong>{metric.value.toLocaleString('ko-KR')}</strong> <span>{metric.unit}</span>
                    </dd>
                    <dd className='readingMetricNote'>{metric.note}</dd>
                </div>
            ))}
        </dl>
    );
}
