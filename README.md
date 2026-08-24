# 🎫 Advanced Discord Ticket Bot

A feature-rich, self-hosted Discord Ticket System built with **Discord.js v14**. Designed with multi-category support, drop-down menu selection, instant staff role tagging, transcripts, and an intelligent 24-hour auto-close inactivity timer with manual cancellation.

---

## 🛠️ Features

* **Interactive Dropdown Panel:** Deploys a clean ticket selection panel via the `/setup-ticket` slash command.
* **Multiple Categories:** Includes separate options for **Support**, **Staff Applications**, **Partnerships**, and **Giveaways**.
* **Role-Based Permissions & Pings:** Automatically restricts channel visibility to the ticket creator and the designated category staff role, while auto-pinging them upon creation.
* **HTML + Messages Transcripts:** Automatically compiles and exports clean chat logs to your designated logs channel when a ticket is closed.
* **24-Hour Inactivity Auto-Close:** Automatically warns and closes tickets left inactive for 24+ hours.
* **Cancel Auto-Close:** Users or staff can click a button or send a message to cancel the auto-close countdown.

---

## 📋 Prerequisites

* [Node.js](https://nodejs.org/) (v16.9.0 or higher recommended)
* A Discord Bot Token with **Server Members Intent** and **Message Content Intent** enabled.

---

## 🚀 Installation & Setup Guide

1. **Clone or Download** this project folder to your local machine.
2. Open your terminal inside the project directory and install dependencies:
   ```bash
   npm install
3. Rename the provided `.env.example` file to `.env` and fill in your bot token, client ID, and log channel ID.

## 📄 License & Credits

Owner / Developer: minus_tech

Tutorial/Youtube: @MinusTech-07

Built Using: discord.js & discord-html-transcripts
