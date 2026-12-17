import { useEffect } from 'react';
import {
  ActionIcon,
  Badge,
  Box,
  Container,
  Group,
  Stack,
  Text,
  rem,
} from '@mantine/core';
import { ChevronLeft } from '@boxicons/react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { camerasAPI, dispatchMessagesAPI } from '../../../shared/services/api';
import { formatRelativeTime } from '../../../shared/utils/helpers';
import { resolveMediaUrl } from '../../../shared/utils/mediaUrl';
import { STATUS_BADGE_COLORS as STATUS_COLOR } from '../../../shared/utils/constants';
import type { Camera, DispatchMessage } from '../../../shared/types';
import { IncidentClosedNotice } from '../../components/incidents/IncidentClosedNotice';
import { IncidentDetailSheet } from '../../components/incidents/IncidentDetailSheet';
import { IncidentEvidence } from '../../components/incidents/IncidentEvidence';
import { MessageDetailSkeleton } from '../../components/tanod/messages/MessageDetailSkeleton';
import { MessageDetailCard } from '../../components/tanod/messages/MessageDetailCard';
import { messageTypeLabel } from '../../components/tanod/messages/messageMeta';
import { incidentTypeColor } from '../../components/incidents/incidentMeta';

interface MessageResponse {
  data: DispatchMessage;
}

export default function DispatchDetailsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const messageId = Number(id);

  // Return to whatever list the user came from (messages or history).
  const fromHistory = (location.state as { from?: string } | null)?.from === 'history';
  const goBack = () =>
    navigate(fromHistory ? '/tanod/history' : '/tanod/messages', { replace: true });

  const { data, isLoading } = useQuery({
    queryKey: ['dispatch-message', messageId],
    queryFn: () => dispatchMessagesAPI.get(messageId),
    enabled: !!messageId,
    refetchInterval: 15000,
  });

  const message = data?.data;

  const markRead = useMutation({
    mutationFn: () => dispatchMessagesAPI.markRead(messageId),

    /* Clear the unread rail in the same tick the page opens. */
    onMutate: () => {
      queryClient.setQueryData<MessageResponse>(['dispatch-message', messageId], (old) =>
        old ? { ...old, data: { ...old.data, is_read: true } } : old
      );
    },

    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dispatch-messages'] });
    },

    onError: () => {
      // Put the read state back if the server rejected it.
      queryClient.invalidateQueries({ queryKey: ['dispatch-message', messageId] });
    },
  });

  useEffect(() => {
    if (message && !message.is_read) {
      markRead.mutate();
    }
    // Only the message identity and read state should trigger a mark-read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message?.id, message?.is_read]);

  const incident = message?.incident_data;

  // The incident record carries camera id/name; location comes from the camera.
  const { data: camera } = useQuery({
    queryKey: ['camera', incident?.camera],
    queryFn: async () => {
      const res = await camerasAPI.get(incident!.camera as number);
      return res.data as Camera;
    },
    enabled: !!incident?.camera,
    staleTime: 5 * 60 * 1000,
  });

  if (isLoading || !message || !incident) {
    return <MessageDetailSkeleton />;
  }

  const status = incident.status;
  const statusColor = STATUS_COLOR[status] || 'gray';
  const isResolved = status === 'Resolved';
  const isDismissed = status === 'Dismissed';
  const showStatus = isResolved || isDismissed;
  const cameraName = incident.camera_name
    || (incident.camera ? `Camera #${incident.camera}` : 'Unknown camera');
  const confidencePct = Math.round(incident.confidence_score * 100);

  return (
    <Container size="sm" py="md" pb="xl" px={0}>
      {/* Identity: same header format as chief/operator incident details. */}
      <Group justify="space-between" align="center" gap="sm" wrap="nowrap" mb="md">
        <Group gap={rem(6)} wrap="nowrap" style={{ minWidth: 0 }}>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="lg"
            radius="md"
            onClick={goBack}
            aria-label="Go back"
            style={{ flexShrink: 0 }}
          >
            <ChevronLeft width={24} height={24} />
          </ActionIcon>

          <Box style={{ minWidth: 0 }}>
            <Text fw={800} fz={rem(20)} lh={1.2} truncate>
              {message.title.toUpperCase()}
            </Text>
            <Text fz={rem(13)} c="dimmed" lh={1.4} mt={rem(2)} truncate>
              Detected {formatRelativeTime(incident.detected_at)}
            </Text>
          </Box>
        </Group>

        {showStatus && (
          <Badge
            variant="light"
            color={statusColor}
            size="lg"
            radius="sm"
            tt="none"
            styles={{ label: { fontWeight: 700 } }}
          >
            {status}
          </Badge>
        )}
      </Group>

      <IncidentEvidence
        src={resolveMediaUrl(incident.evidence_image) ?? null}
        incidentId={incident.id}
        typeLabel={messageTypeLabel(incident.incident_type)}
      />

      <MessageDetailCard message={message} />

      <IncidentDetailSheet
        incidentId={incident.id ?? message.incident}
        cameraName={cameraName}
        locationName={camera?.location_name || null}
        detectedAt={incident.detected_at}
        confidencePct={confidencePct}
        confidenceColor={incidentTypeColor(incident.incident_type)}
      />

      {isDismissed && (
        <IncidentClosedNotice
          status="Dismissed"
          statusColor={statusColor}
          closedAt={incident.dismissed_at}
          reason={incident.dismiss_reason}
          notes={incident.dismiss_notes}
        />
      )}

      {isResolved && (
        <IncidentClosedNotice
          status="Resolved"
          statusColor={statusColor}
          closedAt={incident.resolved_at}
        />
      )}

      {/* Dispatch-specific: the order/message from command. */}
    </Container>
  );
}
