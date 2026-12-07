import { useEffect, useState } from 'react';
import { ToastStack } from '../components/Feedback';
import { Splitter } from '../components/Splitter';
import { ChatScreen } from '../screens/ChatScreen';
import { ComponentGallery } from '../screens/ComponentGallery';
import { IntegratedTerminal } from '../screens/IntegratedTerminal';
import { ProjectSettingsDialog } from '../screens/ProjectSettingsDialog';
import {
  ActivityLogScreen,
  AutonomyScreen,
  ExperimentScreen,
  InboxScreen,
  MemoryScreen,
  SkillsScreen,
  TasksScreen,
} from '../screens/SecondaryScreens';
import { SettingsScreen } from '../screens/SettingsScreen';
import { usePrototype } from '../state/store';
import type { ViewportPresetId } from '../state/types';
import { ChatHeader } from './ChatHeader';
import { RightWorkspace } from './RightWorkspace';
import { Sidebar } from './Sidebar';
import { StatusBar } from './StatusBar';

const VIEWPORT_DIMENSIONS: Record<Exclude<ViewportPresetId, 'auto'>, { w: number; h: number }> = {
  '2560x1440': { w: 2560, h: 1440 },
  '1920x1080': { w: 1920, h: 1080 },
  '1600x900': { w: 1600, h: 900 },
  '1466x913': { w: 1466, h: 913 },
  '1366x768': { w: 1366, h: 768 },
  '1280x720': { w: 1280, h: 720 },
  '1024x768': { w: 1024, h: 768 },
};

export function AppShell() {
  const { state, dispatch } = usePrototype();
  const [winSize, setWinSize] = useState(() =>
    typeof window === 'undefined'
      ? { w: 1440, h: 900 }
      : { w: window.innerWidth, h: window.innerHeight },
  );
  const [dragAxis, setDragAxis] = useState<'col' | 'row' | null>(null);

  useEffect(() => {
    const onResize = () => setWinSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey && !event.shiftKey && !event.altKey && (event.key === '`' || event.code === 'Backquote')) {
        event.preventDefault();
        dispatch({ type: 'PATCH_LAYOUT', patch: { terminalOpen: !state.layout.terminalOpen } });
      } else if (event.ctrlKey && event.shiftKey && (event.key === 'D' || event.key === 'd' || event.code === 'KeyD')) {
        event.preventDefault();
        dispatch({ type: 'SET_DEMO_HUD_VISIBLE', visible: !state.demoHudVisible });
      } else if (event.ctrlKey && event.shiftKey && (event.key === 'G' || event.key === 'g' || event.code === 'KeyG')) {
        event.preventDefault();
        dispatch({ type: 'SET_SCREEN', screen: state.screen === 'gallery' ? 'chat' : 'gallery' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dispatch, state.layout.terminalOpen, state.demoHudVisible, state.screen]);

  const presetDims = state.viewportPreset === 'auto' ? null : VIEWPORT_DIMENSIONS[state.viewportPreset];
  const effectiveViewportW = presetDims ? Math.min(presetDims.w, winSize.w - 16) : winSize.w;
  const effectiveViewportH = presetDims ? Math.min(presetDims.h, winSize.h - 16) : winSize.h;

  const isChatScreen = state.screen === 'chat';
  const minCenter = effectiveViewportW < 1100 ? 300 : 380;

  let effectiveSidebarOpen = state.layout.sidebarOpen && effectiveViewportW >= 740;
  let effectiveRightOpen = isChatScreen && state.layout.rightOpen && effectiveViewportW >= 760;

  if (effectiveSidebarOpen && effectiveRightOpen && effectiveViewportW < 1080) {
    effectiveRightOpen = false;
  }

  const sidebarWidth = effectiveSidebarOpen
    ? Math.max(200, Math.min(360, state.layout.sidebarWidth))
    : 0;

  const maxRightAllowed = Math.max(280, effectiveViewportW - sidebarWidth - minCenter);
  const desiredRightWidth = state.layout.rightExpanded
    ? Math.max(state.layout.rightWidth, Math.round((effectiveViewportW - sidebarWidth) * 0.62))
    : state.layout.rightWidth;
  const rightWidth = effectiveRightOpen
    ? Math.max(280, Math.min(maxRightAllowed, desiredRightWidth))
    : 0;

  if (effectiveRightOpen && effectiveViewportW - sidebarWidth - rightWidth < minCenter) {
    effectiveSidebarOpen = false;
  }

  const maxTermHeight = Math.max(120, Math.round(effectiveViewportH * 0.56));
  const terminalHeight = Math.max(120, Math.min(maxTermHeight, state.layout.terminalHeight));

  const shellClasses = [
    'c2-shell',
    presetDims ? 'c2-shell--viewport-framed' : '',
    dragAxis === 'col' ? 'c2-shell--resizing-col' : dragAxis === 'row' ? 'c2-shell--resizing-row' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={shellClasses} data-theme={state.theme} data-testid="c2-shell">
      <div
        className={`c2-frame ${presetDims ? 'c2-frame--preset' : ''}`.trim()}
        style={
          presetDims
            ? { width: `${effectiveViewportW}px`, height: `${effectiveViewportH}px` }
            : undefined
        }
      >
        <div className="c2-body">
          {effectiveSidebarOpen ? (
            <>
              <Sidebar width={sidebarWidth} />
              <Splitter
                orientation="vertical"
                value={sidebarWidth}
                min={200}
                max={360}
                ariaLabel="Розділювач ширини лівої панелі"
                onChange={next => dispatch({ type: 'PATCH_LAYOUT', patch: { sidebarWidth: next } })}
                onDragStateChange={dragging => setDragAxis(dragging ? 'col' : null)}
                onReset={() => dispatch({ type: 'PATCH_LAYOUT', patch: { sidebarWidth: 256 } })}
              />
            </>
          ) : null}

          <div className="c2-workbench">
            <div className="c2-workbench__top">
              <main className="c2-main" data-testid="main-area">
                <ChatHeader
                  effectiveSidebarOpen={effectiveSidebarOpen}
                  effectiveRightOpen={effectiveRightOpen}
                />

                {state.screen === 'chat' ? <ChatScreen /> : null}
                {state.screen === 'inbox' ? <InboxScreen /> : null}
                {state.screen === 'tasks' ? <TasksScreen /> : null}
                {state.screen === 'memory' ? <MemoryScreen /> : null}
                {state.screen === 'skills' ? <SkillsScreen /> : null}
                {state.screen === 'autonomy' ? <AutonomyScreen /> : null}
                {state.screen === 'experiment' ? <ExperimentScreen /> : null}
                {state.screen === 'log' ? <ActivityLogScreen /> : null}
                {state.screen === 'settings' ? <SettingsScreen /> : null}
                {state.screen === 'gallery' ? <ComponentGallery /> : null}
              </main>

              {effectiveRightOpen ? (
                <>
                  <Splitter
                    orientation="vertical"
                    invertDelta
                    value={rightWidth}
                    min={280}
                    max={maxRightAllowed}
                    ariaLabel="Розділювач ширини правої панелі"
                    onChange={next => dispatch({ type: 'PATCH_LAYOUT', patch: { rightWidth: next, rightExpanded: false } })}
                    onDragStateChange={dragging => setDragAxis(dragging ? 'col' : null)}
                    onReset={() => dispatch({ type: 'PATCH_LAYOUT', patch: { rightWidth: 460, rightExpanded: false } })}
                  />
                  <RightWorkspace
                    width={rightWidth}
                    onDragStateChange={dragging => setDragAxis(dragging ? 'col' : null)}
                  />
                </>
              ) : null}
            </div>

            {isChatScreen && state.layout.terminalOpen ? (
              <>
                <Splitter
                  orientation="horizontal"
                  invertDelta
                  value={terminalHeight}
                  min={120}
                  max={maxTermHeight}
                  ariaLabel="Розділювач висоти термінала"
                  onChange={next => dispatch({ type: 'PATCH_LAYOUT', patch: { terminalHeight: next } })}
                  onDragStateChange={dragging => setDragAxis(dragging ? 'row' : null)}
                  onReset={() => dispatch({ type: 'PATCH_LAYOUT', patch: { terminalHeight: 240 } })}
                />
                <IntegratedTerminal />
              </>
            ) : null}
          </div>
        </div>

        <StatusBar />
      </div>

      <ProjectSettingsDialog />
      <ToastStack
        items={state.toasts}
        onDismiss={id => dispatch({ type: 'DISMISS_TOAST', id })}
      />
    </div>
  );
}
