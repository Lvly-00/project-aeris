import { useState } from 'react';
import { resolveMediaUrl } from '../../../shared/utils/mediaUrl';
import { ChevronRight } from '@boxicons/react';
import { Paper, Group, Stack, Text, Box, Progress, Badge, Image, rem, useMantineTheme } from '@mantine/core';
import { Incident } from '../../../shared/types/index';
import { STATUS_COLORS, STATUS_BADGE_COLORS, STATUS_LABELS, SEVERITY_COLORS } from '../../../shared/utils/constants';
import { formatRelativeTime } from '../../../shared/utils/helpers';
import { incidentTypeColor } from '../incidents/incidentMeta';
import { dismissReasonLabel } from '../incidents/dismissReasons';

interface IncidentCardProps {
    incident: Incident;
    onClick?: (incident: Incident) => void;
}

const TYPE_LABEL: Record<string, string> = {
    Fire: 'Fire Incident',
    Smoke: 'Smoke Detected',
    Vehicle_Accident: 'Vehicular Accident',
};

export const IncidentCard = ({ incident, onClick }: IncidentCardProps) => {
    const theme = useMantineTheme();
    const [hovered, setHovered] = useState(false);
    const [imageFailed, setImageFailed] = useState(false);

    const evidenceSrc = resolveMediaUrl(incident.evidence_image);
    const hasEvidence = !!evidenceSrc && !imageFailed;
    const color = incidentTypeColor(incident.incident_type);
    const accentColor = STATUS_COLORS[incident.status] || SEVERITY_COLORS[incident.severity] || '#fa5252';

    return (
        <Paper
            withBorder
            p="md"
            radius="md"
            onClick={() => onClick?.(incident)}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            style={{
                cursor: onClick ? 'pointer' : 'default',
                overflow: 'hidden',
                backgroundColor: 'var(--mantine-color-body)',
                /*
                 * Only the top/right/bottom borders react to hover. Setting the
                 * `borderColor` shorthand here would rewrite the left accent on
                 * hover and React never re-applies the unchanged `borderLeft`,
                 * leaving the stripe grey after the pointer leaves.
                 */
                borderTopColor:
                    hovered && onClick ? 'var(--mantine-color-gray-4)' : undefined,
                borderRightColor:
                    hovered && onClick ? 'var(--mantine-color-gray-4)' : undefined,
                borderBottomColor:
                    hovered && onClick ? 'var(--mantine-color-gray-4)' : undefined,
                borderLeft: `${rem(4)} solid ${accentColor}`,
                boxShadow: hovered && onClick ? 'var(--mantine-shadow-sm)' : 'none',
                transition: 'background-color 150ms ease, border-color 150ms ease, box-shadow 150ms ease',
            }}
        >
            <Group align="flex-start" wrap="nowrap" gap="md">
                {/* Evidence Image */}
                {hasEvidence ? (
                    <Image
                        src={evidenceSrc}
                        alt="Incident snapshot"
                        w={64}
                        h={88}
                        fit="cover"
                        radius="md"
                        style={{ flexShrink: 0 }}
                        onError={() => setImageFailed(true)}
                    />
                ) : (
                    <Box
                        style={{
                            borderRadius: theme.radius.md,
                            backgroundColor: `var(--mantine-color-${color}-light)`,
                            color: `var(--mantine-color-${color}-6)`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: rem(64),
                            height: rem(88),
                            flexShrink: 0,
                        }}
                    >
                        <Text c="dimmed" fz={rem(12)} fw={500}>
                          {incident.incident_type?.replace(/_/g, ' ')}
                        </Text>
                    </Box>
                )}

                {/* Content Section */}
                <Stack gap={rem(2)} style={{ flex: 1, minWidth: 0 }}>
                    {/* Header Row: Title & Badge */}
                    <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
                        <Text fw={700} size="md" lh={1.25}>
                            {TYPE_LABEL[incident.incident_type] || incident.incident_type?.replace(/_/g, ' ')}
                        </Text>

                        <Badge
                            variant="outline"
                            color={STATUS_BADGE_COLORS[incident.status] || 'red'}
                            radius="xl"
                            size="sm"
                            styles={{
                                root: { borderWidth: rem(1), textTransform: 'capitalize' },
                                label: { fontWeight: 700 },
                            }}
                        >
                            {STATUS_LABELS[incident.status] || incident.status}
                        </Badge>
                    </Group>

                    {/* Incident ID & Relative Time */}
                    {/* <Text size="xs" c="dimmed" mt={2}>
                        INC-2026-{String(incident.id).padStart(6, '0')}
                    </Text> */}
                    <Text size="sm" c="dimmed">
                        {formatRelativeTime(
                            incident.resolved_at || incident.dismissed_at || incident.detected_at
                        )}
                    </Text>

                    {/* History keeps the reason a dismissed incident closed. */}
                    {incident.status === 'Dismissed' && dismissReasonLabel(incident.dismiss_reason) && (
                        <Text size="xs" c="dimmed" lineClamp={1}>
                            Reason: {dismissReasonLabel(incident.dismiss_reason)}
                        </Text>
                    )}

                    {/* AI Confidence Section */}
                    <Box mt={rem(8)}>
                        <Text size="sm" c="dimmed" fw={500} mb={rem(4)}>
                            AI Confidence
                        </Text>
                        <Group gap="xs" align="center" wrap="nowrap">
                            <Progress
                                color={color}
                                value={incident.confidence_score * 100}
                                size="sm"
                                radius="xl"
                                style={{ flex: 1 }}
                            />
                            <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>
                                <Text fw={700} size="md">
                                    {Math.round(incident.confidence_score * 100)}%
                                </Text>
                                {onClick && (
                                    <ChevronRight
                                        width={20}
                                        height={20}
                                        color={theme.colors.gray[5]}
                                        strokeWidth={2.5}
                                    />
                                )}
                            </Group>
                        </Group>
                    </Box>
                </Stack>
            </Group>
        </Paper>
    );
};