---
layout: home
title: Conflux.js
titleTemplate: Fluxer meta-framework v2
description: Modern, type-safe, secure meta-framework for building Fluxer bots.

hero:
  name: Conflux.js
  text: Fluxer bots, engineered.
  tagline: Type-safe commands, declarative args, precomputed middleware, Rolldown builds, and zero-config DX for @fluxerjs/core.
  image:
    src: /transparent.png
    alt: Conflux
  actions:
    - theme: brand
      text: Get started
      link: /guides/getting-started
    - theme: alt
      text: What's new in v2
      link: /guides/migration-v2
    - theme: alt
      text: API reference
      link: /api/

features:
  - icon: '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/></svg>'
    title: Rolldown-Powered Build & Dev
    details: Fast tsdown 0.23 bundling with TypeScript config hot-reload, build manifests, graceful restarts, and package-manager-agnostic dev mode.
    link: /guides/performance
    linkText: Performance guide
  - icon: '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></svg>'
    title: Typed Commands, Args & Subcommands
    details: Author commands with defineCommand(), declarative argument schemas, subcommand routing, built-in cooldowns, and access guards.
    link: /guides/commands
    linkText: Commands guide
  - icon: '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/><path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"/><path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"/></svg>'
    title: Precomputed Middleware Chains
    details: Global, directory, and command middleware precomputed at startup with ctx.state sharing and clean ctx.stop() short-circuiting.
    link: /guides/middleware
    linkText: Middleware guide
  - icon: '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg>'
    title: Security by Default
    details: Automatic bot token redaction in error logs, 0600 .env scaffolding, bounded argument tokenization, and safe permission resolution.
    link: /guides/security
    linkText: Security guide
  - icon: '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/></svg>'
    title: Scoped Event Pipelines
    details: Author typed handlers with defineEvent(), once listeners, numeric priority ordering, and per-dispatch stopPropagation().
    link: /guides/events
    linkText: Events guide
  - icon: '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="m7 10 3 3-3 3"/><line x1="13" x2="17" y1="16" y2="16"/></svg>'
    title: Built-In Diagnostics CLI
    details: Validate configs, tokens, commands, and events offline with conflux check and inspect your workspace with conflux info.
    link: /guides/cli
    linkText: CLI reference
---

<div class="home-quickstart">
  <div class="home-quickstart-header">
    <span class="home-quickstart-eyebrow">Quick start</span>
    <h2 class="home-quickstart-title">Scaffold a Conflux v2 bot in seconds</h2>
    <p class="home-quickstart-subtitle">
      Zero boilerplate — TypeScript, Rolldown bundling, typed commands, and diagnostics out of the box.
    </p>
  </div>

<PackageManagerSwitcher
  defaultManager="pnpm"
  npm="npm create @confluxjs/create-conflux@latest"
  pnpm="pnpm create @confluxjs/create-conflux"
  yarn="yarn create @confluxjs/create-conflux"
  bun="bunx @confluxjs/create-conflux"
/>
</div>

<div class="home-credits">
  <p>
    Conflux.js is inspired by <a href="https://commandkit.dev/" target="_blank" rel="noreferrer">CommandKit</a> — conventions, scaffolding, and docs-first ergonomics adapted for Fluxer bots. See <a href="/contributing/credits">Credits</a> for full acknowledgments.
  </p>
</div>
