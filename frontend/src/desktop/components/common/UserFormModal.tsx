import React from 'react';
import {
  Modal, Stack, Group, TextInput, Select, Button, Box, Divider,
  Title, ActionIcon, Text
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { Envelope, Edit, Lock, ShieldAlt, User,  UserPlus, X } from '@boxicons/react';
import PasswordRequirements from '../../../shared/components/PasswordRequirements';
import NoCopyPasswordInput from '../../../shared/components/NoCopyPasswordInput';
import { validatePassword } from '../../../shared/utils/password';
import { formFieldStyles, FIELD_BUTTON_HEIGHT, FIELD_BUTTON_FONT_SIZE } from '../../../shared/theme/formFieldStyles';

const ORANGE = '#FF6B00';
const SUBMIT = '#FF5722';
const DIMMED = 'var(--mantine-color-dimmed)';

interface UserFormModalProps {
    opened: boolean;
    onClose: () => void;
    /** Returns a field-error map when the server responds with field-level errors; void on success. */
    onSubmit: (values: any) => Promise<Record<string, string> | void>;
    initialValues?: any;
    loading: boolean;
    isEdit?: boolean;
    isView?: boolean;
    onEdit?: () => void;
    /** Field-level errors returned by the server (e.g. duplicate email). Displayed beside each input. */
    serverFieldErrors?: Record<string, string>;
}

export function UserFormModal({ opened, onClose, onSubmit, initialValues, loading, isEdit, isView, onEdit, serverFieldErrors = {} }: UserFormModalProps) {
    const form = useForm({
        initialValues: isView ? { ...(initialValues || {}), password: '', password2: '' } : initialValues || {
            first_name: '',
            last_name: '',
            email: '',
            password: '',
            password2: '',
            role: 'Barangay Tanod',
        },
        validate: {
            email: (val) => (!val ? 'Email is required' : /^\S+@\S+$/.test(val) ? null : 'Invalid email'),
            // Password is only required when creating a new user
            password: (val) => (!isEdit && !isView ? validatePassword(val) : null),
            password2: (val, values) => (!isEdit && !isView && val !== values.password ? 'Passwords do not match' : null),
        },
    });

    // Reset form when modal opens with new data
    React.useEffect(() => {
        if (opened) {
            if (initialValues) form.setValues(initialValues);
            else form.reset();
        }
    }, [opened, initialValues]);

    // Merge server-side field errors into the form's error state
    React.useEffect(() => {
        if (!opened) return;
        if (Object.keys(serverFieldErrors).length === 0) return;
        form.setErrors(serverFieldErrors);
    }, [serverFieldErrors, opened]);

    const handleSubmit = async (values: any) => {
        const result = await onSubmit(values);
        // If the parent returned field errors, they are already applied via
        // the useEffect above. Nothing further needed here.
        if (result && typeof result === 'object') {
            form.setErrors(result);
        }
    };

    return (
        <Modal
            opened={opened}
            onClose={onClose}
            withCloseButton={false}
            centered
            radius="lg"
            size="compact-lg"
            padding="xl"
        >
            {/* Custom Header Section */}
            <Group justify="space-between" align="flex-start" mb="lg" wrap="wrap" gap="sm">
                <Group align="center" gap="md" style={{ flex: 1, minWidth: 200 }}>
                    <Box
                        bg={ORANGE}
                        p={10}
                        style={{ borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                    >
                        {isView ? (
                            <User width={28} height={28} style={{ color: 'white', display: 'block' }} />
                        ) : isEdit ? (
                            <Box style={{ position: 'relative' }}>
                                <User width={28} height={28} style={{ color: 'white', display: 'block' }} />
                                <Box
                                    bg="#ffffff"
                                    style={{
                                        position: 'absolute',
                                        bottom: -3,
                                        right: -3,
                                        width: 15,
                                        height: 15,
                                        borderRadius: '50%',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                    }}
                                >
                                    <Edit width={10} height={10} style={{ color: ORANGE, display: 'block' }} />
                                </Box>
                            </Box>
                        ) : (
                            <UserPlus width={28} height={28} style={{ color: 'white', display: 'block' }} />
                        )}
                    </Box>
                    <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
                        <Title order={3} fw={700}>{isView ? 'View User Account' : isEdit ? 'Edit User Account' : 'Add New User'}</Title>
                        <Text c="dimmed" fz="sm" fw={400} style={{ maxWidth: 300, lineHeight: 1.4 }}>
                            {isView
                                ? 'Review the account details and role assignment.'
                                : isEdit
                                    ? 'Update the account details and role assignment.'
                                    : 'Enter the new account details and role.'}
                        </Text>
                    </Stack>
                </Group>
                <ActionIcon variant="transparent" color="gray" onClick={onClose} aria-label="Close">
                    <X width={24} height={24} />
                </ActionIcon>
            </Group>
            <Divider mx="-xl" mb="xl" />

            <Box>
                <form onSubmit={form.onSubmit(handleSubmit)}>
                    <Stack gap="lg">
                        <Group grow>
                            <TextInput
                                label="First Name"
                                withAsterisk
                                placeholder="Juan"
                                maxLength={100}
                                {...form.getInputProps('first_name')}
                                radius="md"
                                size="md"
                                readOnly={isView}
                                leftSection={<User width={18} height={18} color={DIMMED} />}
                                styles={{
                                    ...formFieldStyles,
                                    input: { ...formFieldStyles.input, border: '1.5px solid var(--mantine-color-default-border)' },
                                }}
                            />
                            <TextInput
                                label="Last Name"
                                withAsterisk
                                placeholder="Dela Cruz"
                                maxLength={100}
                                {...form.getInputProps('last_name')}
                                radius="md"
                                size="md"
                                readOnly={isView}
                                leftSection={<User width={18} height={18} color={DIMMED} />}
                                styles={{
                                    ...formFieldStyles,
                                    input: { ...formFieldStyles.input, border: '1.5px solid var(--mantine-color-default-border)' },
                                }}
                            />
                        </Group>

                        <TextInput
                            label="Email"
                            withAsterisk
                            placeholder="juan@example.com"
                            maxLength={254}
                            {...form.getInputProps('email')}
                            radius="md"
                            size="md"
                            readOnly={isView}
                            leftSection={<Envelope width={18} height={18} color={DIMMED} />}
                            styles={{
                                    ...formFieldStyles,
                                    input: { ...formFieldStyles.input, border: '1.5px solid var(--mantine-color-default-border)' },
                                }}
                        />

                        {!isEdit && !isView && (
                            <Group grow align="flex-start">
                                <Stack gap="sm">
                                    <NoCopyPasswordInput
                                        label="Password"
                                        withAsterisk
                                        placeholder="Enter password"
                                        maxLength={128}
                                        {...form.getInputProps('password')}
                                        radius="md"
                                        size="md"
                                        leftSection={<Lock width={18} height={18} color={DIMMED} />}
                                        styles={{
                                    ...formFieldStyles,
                                    input: { ...formFieldStyles.input, border: '1.5px solid var(--mantine-color-default-border)' },
                                }}
                                    />
                                    <Box>
                                        <PasswordRequirements password={form.values.password} />
                                    </Box>
                                </Stack>
                                <NoCopyPasswordInput
                                    label="Confirm Password"
                                    withAsterisk
                                    placeholder="Re-enter password"
                                    maxLength={128}
                                    {...form.getInputProps('password2')}
                                    radius="md"
                                    size="md"
                                    leftSection={<Lock width={18} height={18} color={DIMMED} />}
                                    styles={{
                                    ...formFieldStyles,
                                    input: { ...formFieldStyles.input, border: '1.5px solid var(--mantine-color-default-border)' },
                                }}
                                />
                            </Group>
                        )}

                        <Select
                            label="Role"
                            withAsterisk
                            placeholder="Select role"
                            data={['CCTV Chief', 'CCTV Operator', 'Barangay Tanod']}
                            {...form.getInputProps('role')}
                            radius="md"
                            size="md"
                            disabled={isView}
                            leftSection={<ShieldAlt width={18} height={18} color={DIMMED} />}
                            styles={{
                                    ...formFieldStyles,
                                    input: { ...formFieldStyles.input, border: '1.5px solid var(--mantine-color-default-border)' },
                                }}
                        />

                        {/* Footer Actions */}
                        {isView ? (
                            <Box
                                mx="-xl"
                                px="xl"
                                pt="md"
                                mt="md"
                                style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}
                            >
                                <Button
                                    fullWidth
                                    color="orange"
                                    size="md"
                                    h={FIELD_BUTTON_HEIGHT}
                                    fz={FIELD_BUTTON_FONT_SIZE}
                                    radius="md"
                                    fw={700}
                                    onClick={onEdit}
                                >
                                    Edit
                                </Button>
                            </Box>
                        ) : (
                            <Box
                                mx="-xl"
                                px="xl"
                                pt="md"
                                mt="md"
                                style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}
                            >
                                <Group grow gap="sm">
                                    <Button
                                        variant="default"
                                        color="gray"
                                        size="md"
                                        h={FIELD_BUTTON_HEIGHT}
                                        fz={FIELD_BUTTON_FONT_SIZE}
                                        radius="md"
                                        fw={600}
                                        onClick={onClose}
                                    >
                                        Cancel
                                    </Button>
                                    <Button
                                        color="orange"
                                        size="md"
                                        h={FIELD_BUTTON_HEIGHT}
                                        fz={FIELD_BUTTON_FONT_SIZE}
                                        radius="md"
                                        fw={700}
                                        type="submit"
                                        loading={loading}
                                    >
                                        {isEdit ? 'Update' : 'Save'}
                                    </Button>
                                </Group>
                            </Box>
                        )}
                    </Stack>
                </form>
            </Box>
        </Modal>
    );
}
