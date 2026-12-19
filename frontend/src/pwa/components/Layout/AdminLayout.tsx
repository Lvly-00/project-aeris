import { useState, useEffect } from 'react';
import {
    AppShell, Group, ActionIcon, Text, Stack, UnstyledButton,
    Container, rem, Image, Avatar, Indicator, useMantineTheme
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { Bell, Clipboard, Home, SirenAlt, User } from '@boxicons/react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { authAPI, notificationsAPI } from '../../../shared/services/api';
import { resolveMediaUrl } from '../../../shared/utils/mediaUrl';
import { onWebSocketMessage } from '../../../shared/services/websocket';
import type { AppNotification } from '../../../shared/types';
import { NotificationsModal } from '../NotificationsModal';

const navData = [
    { icon: Home, label: 'Dashboard', path: '/admin/dashboard' },
    { icon: SirenAlt, label: 'Incidents', path: '/admin/incidents' },
    { icon: Clipboard, label: 'History', path: '/admin/history' },
    { icon: User, label: 'Profile', path: '/admin/profile', isAvatar: true },
];

export function AdminLayout() {
    const navigate = useNavigate();
    const location = useLocation();
    const theme = useMantineTheme();

    const [user, setUser] = useState<any>(null);
    const [unreadCount, setUnreadCount] = useState(0);
    const [notifOpen, setNotifOpen] = useState(false);

    // Use theme colors instead of hardcoded hex
    const activeColor = 'var(--mantine-color-orange-filled)';
    const inactiveColor = 'var(--mantine-color-dimmed)';

    const isProfilePage = location.pathname === '/profile' || location.pathname.startsWith('/profile/');

    useEffect(() => {
        const fetchShellData = async () => {
            try {
                const [profileRes, unreadRes] = await Promise.all([
                    authAPI.getProfile(),
                    notificationsAPI.unreadCount(),
                ]);
                setUser(profileRes.data);
                setUnreadCount(unreadRes.data?.unread_count ?? 0);
            } catch (err) {
                console.error('PWA shell data fetch failed:', err);
            }
        };
        fetchShellData();
    }, []);

    /*
     * Keep the header unread badge live: bump the count as
     * notification_new events arrive over the single shared WebSocket.
     * Also poll every 30s as a fallback for when WebSocket delivery
     * fails (e.g. in-memory channel layer with multiple workers).
     */
    useEffect(() => {
        return onWebSocketMessage((data) => {
            if (data.action === 'notification_new') {
                setUnreadCount((prev) => prev + 1);

                const payload = data.payload as AppNotification | undefined;
                if (payload?.title && String(payload.title).endsWith('Detected')) {
                    notifications.show({
                        title: payload.title,
                        message: payload.message || '',
                        color: payload.priority === 'Critical' ? 'red' : 'orange',
                    });
                }
            }
        });
    }, []);

    useEffect(() => {
        const poll = async () => {
            try {
                const res = await notificationsAPI.unreadCount();
                setUnreadCount(res.data?.unread_count ?? 0);
            } catch {
                /* best-effort */
            }
        };
        const id = setInterval(poll, 30_000);
        return () => clearInterval(id);
    }, []);

    return (
        <AppShell
            header={{ height: isProfilePage ? 0 : 70 }}
            footer={{ height: 85 }}
            padding="md"
        >
            {!isProfilePage && (
                <AppShell.Header
                    style={{
                        borderBottom: '1px solid var(--mantine-color-default-border)',
                        backgroundColor: 'var(--mantine-color-body)',
                    }}
                >
                    <Container h="100%" fluid>
                        <Group h="100%" justify="space-between" align="center">
                            <Image src="/icon.png" alt="logo" h={35} w="auto" />
                            <Indicator disabled={unreadCount === 0} label={unreadCount} size={16} color="red" offset={4}>
                                <ActionIcon
                                    variant="transparent"
                                    color="gray"
                                    size="lg"
                                    onClick={() => setNotifOpen(true)}
                                >
                                    <Bell  width={28} height={28} strokeWidth={1.5} />
                                </ActionIcon>
                            </Indicator>
                        </Group>
                    </Container>
                </AppShell.Header>
            )}

            <AppShell.Main bg="var(--mantine-color-body)" style={{ minHeight: '100dvh' }}>
                <Outlet />
            </AppShell.Main>

            <AppShell.Footer
                p="xs"
                style={{
                    borderTop: '1px solid var(--mantine-color-default-border)',
                    backgroundColor: 'var(--mantine-color-body)',
                }}
            >
                <Group justify="space-around" align="center" h="100%" gap={0}>
                    {navData.map((item) => {
                        const isActive = location.pathname.startsWith(item.path);
                        return (
                            <UnstyledButton
                                key={item.label}
                                onClick={() => navigate(item.path)}
                                style={{ flex: 1, height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                            >
                                <Stack gap={4} align="center" justify="center">
                                    {item.isAvatar ? (
                                        <Avatar
                                            src={resolveMediaUrl(user?.profile_picture)}
                                            size={28}
                                            radius="xl"
                                            style={{
                                                border: isActive ? `2px solid ${activeColor}` : '1px solid var(--mantine-color-default-border)',
                                            }}
                                        >
                                            {user?.first_name?.charAt(0).toUpperCase() || <User  width={16} height={16} />}
                                        </Avatar>
                                    ) : (
                                        <item.icon width={24} height={24} strokeWidth={isActive ? 2.5 : 1.5} color={isActive ? 'var(--mantine-color-orange-filled)' : 'var(--mantine-color-dimmed)'} />
                                    )}
                                    <Text size="xs" fw={isActive ? 700 : 500} c={isActive ? 'orange' : 'dimmed'} style={{ fontSize: rem(11) }}>
                                        {item.label}
                                    </Text>
                                </Stack>
                            </UnstyledButton>
                        );
                    })}
                </Group>
            </AppShell.Footer>

            <NotificationsModal
                opened={notifOpen}
                onClose={() => setNotifOpen(false)}
                onUnreadChange={setUnreadCount}
                onNavigate={(n) => {
                    if (n.incident) {
                        /*
                         * Opening a second incident from the tray while one is
                         * already open must not push a new detail page on top
                         * of the first — replace it so one back press returns
                         * to the incidents list.
                         */
                        const onIncidentDetail = location.pathname.startsWith(
                            '/admin/incidents/'
                        );
                        navigate(`/admin/incidents/${n.incident}`, {
                            replace: onIncidentDetail,
                        });
                    }
                }}
            />
        </AppShell>
    );
}