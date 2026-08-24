require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  PermissionsBitField,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
} = require('discord.js');
const { createTranscript } = require('discord-html-transcripts');

const requiredEnv = ['TOKEN', 'CLIENT_ID', 'LOG_CHANNEL_ID', 'GUILD_ID'];
const missingEnv = requiredEnv.filter((name) => !process.env[name]);
if (missingEnv.length) {
  throw new Error(`Missing environment variables: ${missingEnv.join(', ')}`);
}

const categories = {
  support: { label: 'Support', emoji: '🎫', roleId: '1518582246112497711', parentId: '1541392640619315281' },
  staff_application: { label: 'Staff Application', emoji: '🛠️', roleId: '1518582246112497711', parentId: '1541392640619315281' },
  partnership: { label: 'Partnership', emoji: '🤝', roleId: '1518582246112497711', parentId: '1540323773717422140' },
  giveaway: { label: 'Giveaway', emoji: '🎉', roleId: '1518582246112497711', parentId: '1539680200999313449' },
};
const configPath = path.join(__dirname, '..', 'ticket-config.json');
const ticketConfig = { parentId: categories.support.parentId, roleId: categories.support.roleId };
if (fs.existsSync(configPath)) {
  try {
    const savedConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const sharedConfig = savedConfig.parentId && savedConfig.roleId ? savedConfig : savedConfig.support;
    if (sharedConfig?.parentId && sharedConfig?.roleId) {
      ticketConfig.parentId = sharedConfig.parentId;
      ticketConfig.roleId = sharedConfig.roleId;
    }
  } catch (error) {
    console.error('Could not load ticket-config.json:', error.message);
  }
}
for (const category of Object.values(categories)) {
  category.parentId = ticketConfig.parentId;
  category.roleId = ticketConfig.roleId;
}

const tickets = new Map();
const closingTickets = new Set();
const INACTIVITY_WARNING_MS = 24 * 60 * 60 * 1000;
const AUTO_CLOSE_MS = 25 * 60 * 60 * 1000;

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
});

const setupCommand = new SlashCommandBuilder()
  .setName('setup-ticket')
  .setDescription('Post the ticket panel in this channel.');

const configureCommand = new SlashCommandBuilder()
  .setName('setup')
  .setDescription('Configure the shared ticket category and support role.')
  .addStringOption((option) => option
    .setName('category_id')
    .setDescription('Discord category channel ID')
    .setRequired(true))
  .addStringOption((option) => option
    .setName('role_id')
    .setDescription('Discord staff role ID')
    .setRequired(true));

function saveCategoryConfig() {
  fs.writeFileSync(configPath, `${JSON.stringify(ticketConfig, null, 2)}\n`);
}

function ticketPanel() {
  const menu = new StringSelectMenuBuilder()
    .setCustomId('ticket-category')
    .setPlaceholder('Choose a ticket category')
    .addOptions(Object.entries(categories).map(([value, category]) => ({
      label: category.label,
      value,
      emoji: category.emoji,
      description: `Open a ${category.label.toLowerCase()} ticket`,
    })));

  return {
    embeds: [new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle('Need help? Open a ticket')
      .setDescription('Select the category that best matches your request. A private channel will be created for you and our staff team.')],
    components: [new ActionRowBuilder().addComponents(menu)],
  };
}

function closeButton() {
  return new ButtonBuilder()
    .setCustomId('close-ticket')
    .setLabel('Close Ticket')
    .setEmoji('🔒')
    .setStyle(ButtonStyle.Danger);
}

function ticketControls(claimed = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('claim-ticket')
      .setLabel(claimed ? 'Ticket Claimed' : 'Claim Ticket')
      .setEmoji('🙋')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(claimed),
    closeButton(),
  );
}

function scheduleInactivity(channelId) {
  const ticket = tickets.get(channelId);
  if (!ticket) return;
  clearTimeout(ticket.warningTimer);
  clearTimeout(ticket.closeTimer);
  const warningDelay = Math.max(0, ticket.lastActivity + INACTIVITY_WARNING_MS - Date.now());
  const closeDelay = Math.max(0, ticket.lastActivity + AUTO_CLOSE_MS - Date.now());
  ticket.warningTimer = setTimeout(() => warnInactive(channelId), warningDelay);
  ticket.closeTimer = setTimeout(() => closeTicket(channelId, 'automatic inactivity closure'), closeDelay);
}

async function clearWarning(ticket, channel) {
  if (!ticket.warningMessageId) return;
  try {
    const warning = await channel.messages.fetch(ticket.warningMessageId);
    await warning.delete();
  } catch (error) {
    if (error.code !== 10008) console.error('Could not clear inactivity warning:', error.message);
  }
  ticket.warningMessageId = null;
}

async function markActive(channel) {
  const ticket = tickets.get(channel.id);
  if (!ticket) return;
  ticket.lastActivity = Date.now();
  await clearWarning(ticket, channel);
  scheduleInactivity(channel.id);
}

async function warnInactive(channelId) {
  const ticket = tickets.get(channelId);
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!ticket || !channel || !channel.isTextBased()) return;
  if (Date.now() - ticket.lastActivity < INACTIVITY_WARNING_MS) return scheduleInactivity(channelId);

  const warning = await channel.send({
    embeds: [new EmbedBuilder()
      .setColor(0xf1c40f)
      .setTitle('Ticket inactive')
      .setDescription('This ticket will be closed in 1 hour unless activity resumes.')],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('cancel-auto-close')
        .setLabel('Cancel Auto-Close')
        .setStyle(ButtonStyle.Success),
    )],
  });
  ticket.warningMessageId = warning.id;
}

async function createPlainTextTranscript(channel) {
  const messages = [];
  let before;
  while (true) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    messages.push(...batch.values());
    if (batch.size < 100) break;
    before = batch.last().id;
  }

  return [
    `Ticket: ${channel.name}`,
    `Created: ${channel.createdAt.toISOString()}`,
    '',
    ...messages.reverse().map((message) => {
      const attachments = [...message.attachments.values()].map((attachment) => attachment.url);
      const content = message.cleanContent || '[no text content]';
      return `[${message.createdAt.toISOString()}] ${message.author.tag}: ${content}${attachments.length ? `\nAttachments: ${attachments.join(', ')}` : ''}`;
    }),
    '',
  ].join('\n');
}

async function closeTicket(channelId, reason) {
  if (closingTickets.has(channelId)) return;
  closingTickets.add(channelId);
  const ticket = tickets.get(channelId);
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!ticket || !channel) {
    tickets.delete(channelId);
    closingTickets.delete(channelId);
    return;
  }

  clearTimeout(ticket.warningTimer);
  clearTimeout(ticket.closeTimer);
  try {
    const transcript = await createTranscript(channel, {
      limit: -1,
      filename: `${channel.name}.html`,
      poweredBy: false,
    });
    const plainTextTranscript = await createPlainTextTranscript(channel);
    const logChannel = await client.channels.fetch(process.env.LOG_CHANNEL_ID);
    await logChannel.send({
      content: `Ticket **${channel.name}** closed (${reason}).\nOpened by: <@${ticket.ownerId}>`,
      files: [transcript, { attachment: Buffer.from(plainTextTranscript, 'utf8'), name: `${channel.name}.txt` }],
    });
    await channel.delete(`Ticket closed: ${reason}`);
  } catch (error) {
    console.error(`Failed to close ticket ${channelId}:`, error);
    if (channel.isTextBased()) await channel.send('I could not finish closing this ticket. Please contact an administrator.').catch(() => null);
  } finally {
    tickets.delete(channelId);
    closingTickets.delete(channelId);
  }
}

client.once(Events.ClientReady, async (readyClient) => {
  await readyClient.application.commands.set([setupCommand, configureCommand], process.env.GUILD_ID);
  console.log(`Logged in as ${readyClient.user.tag}; /setup-ticket and /setup registered.`);
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isChatInputCommand() && interaction.commandName === 'setup-ticket') {
      await interaction.reply(ticketPanel());
      return;
    }

    if (interaction.isChatInputCommand() && interaction.commandName === 'setup') {
      const parentId = interaction.options.getString('category_id', true);
      const roleId = interaction.options.getString('role_id', true);
      const parent = await interaction.guild.channels.fetch(parentId).catch(() => null);
      const staffRole = await interaction.guild.roles.fetch(roleId).catch(() => null);
      if (!parent || parent.type !== ChannelType.GuildCategory) {
        return interaction.reply({ content: `Category ID ${parentId} was not found in this server or is not a category channel.`, ephemeral: true });
      }
      if (!staffRole) {
        return interaction.reply({ content: `Role ID ${roleId} was not found in this server.`, ephemeral: true });
      }
      ticketConfig.parentId = parent.id;
      ticketConfig.roleId = staffRole.id;
      for (const category of Object.values(categories)) {
        category.parentId = parent.id;
        category.roleId = staffRole.id;
      }
      saveCategoryConfig();
      await interaction.reply({ content: `All ticket types now use category <#${parent.id}> and support role <@&${staffRole.id}>.`, ephemeral: true });
      return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId === 'ticket-category') {
      const category = categories[interaction.values[0]];
      const existing = [...tickets.values()].find((ticket) => ticket.ownerId === interaction.user.id && ticket.guildId === interaction.guildId);
      if (existing) return interaction.reply({ content: `You already have an open ticket: <#${existing.channelId}>`, ephemeral: true });

      const parent = await interaction.guild.channels.fetch(ticketConfig.parentId).catch(() => null);
      const staffRole = await interaction.guild.roles.fetch(ticketConfig.roleId).catch(() => null);
      if (!parent || parent.type !== ChannelType.GuildCategory) {
        return interaction.reply({ content: `The shared ticket category is not configured in this server. Check category ID ${ticketConfig.parentId}.`, ephemeral: true });
      }
      if (!staffRole) {
        return interaction.reply({ content: `The shared support role is not configured in this server. Check role ID ${ticketConfig.roleId}.`, ephemeral: true });
      }

      const channel = await interaction.guild.channels.create({
        name: `${category.label}-${interaction.user.username}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 90),
        type: ChannelType.GuildText,
        parent: ticketConfig.parentId,
        permissionOverwrites: [
          { id: interaction.guild.roles.everyone.id, type: 1, deny: [PermissionsBitField.Flags.ViewChannel] },
          { id: interaction.user.id, type: 0, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory] },
          { id: ticketConfig.roleId, type: 1, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory] },
          { id: client.user.id, type: 0, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory, PermissionsBitField.Flags.ManageChannels] },
        ],
      });
      tickets.set(channel.id, { channelId: channel.id, guildId: interaction.guildId, ownerId: interaction.user.id, staffRoleId: ticketConfig.roleId, lastActivity: Date.now(), warningMessageId: null, claimedBy: null });
      scheduleInactivity(channel.id);
      await channel.send({ content: `<@&${ticketConfig.roleId}> <@${interaction.user.id}>`, embeds: [new EmbedBuilder().setColor(0x57f287).setTitle(`${category.emoji} ${category.label} Ticket`).setDescription('Thanks for contacting the team. Please describe your request here. A staff member will be with you shortly.')], components: [ticketControls()] });
      await interaction.reply({ content: `Your ticket is ready: ${channel}`, ephemeral: true });
      return;
    }

    if (interaction.isButton() && interaction.customId === 'claim-ticket') {
      const ticket = tickets.get(interaction.channelId);
      if (!ticket) return interaction.reply({ content: 'This ticket is already closed.', ephemeral: true });
      if (!interaction.member.roles.cache.has(ticket.staffRoleId)) {
        return interaction.reply({ content: 'Only the support role can claim tickets.', ephemeral: true });
      }
      if (ticket.claimedBy) {
        return interaction.reply({ content: `This ticket is already claimed by <@${ticket.claimedBy}>.`, ephemeral: true });
      }
      ticket.claimedBy = interaction.user.id;
      await markActive(interaction.channel);
      await interaction.update({ components: [ticketControls(true)] });
      await interaction.channel.send(`This ticket has been claimed by <@${interaction.user.id}>.`);
      return;
    }

    if (interaction.isButton() && interaction.customId === 'cancel-auto-close') {
      const ticket = tickets.get(interaction.channelId);
      if (!ticket) return interaction.reply({ content: 'This ticket is already closed.', ephemeral: true });
      await markActive(interaction.channel);
      await interaction.reply({ content: 'Auto-close cancelled. The inactivity timer has been reset.', ephemeral: true });
      return;
    }

    if (interaction.isButton() && interaction.customId === 'close-ticket') {
      await interaction.deferReply({ ephemeral: true });
      await interaction.editReply('Closing ticket and saving the transcript...');
      await closeTicket(interaction.channelId, `closed by ${interaction.user.tag}`);
    }
  } catch (error) {
    console.error('Interaction error:', error);
    if (!interaction.replied && !interaction.deferred) await interaction.reply({ content: 'Something went wrong while handling that request.', ephemeral: true }).catch(() => null);
  }
});

client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot || !tickets.has(message.channelId)) return;
  await markActive(message.channel);
});

client.login(process.env.TOKEN);
