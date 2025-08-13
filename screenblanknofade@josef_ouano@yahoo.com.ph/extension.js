/* extension.js
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 2 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 *
 * SPDX-License-Identifier: GPL-2.0-or-later
 */
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gdk from 'gi://Gdk';
import St from 'gi://St';
import UPower from 'gi://UPowerGlib';
import Meta from 'gi://Meta';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const LOCKDOWN_SCHEMA = 'org.gnome.desktop.lockdown';
const DISABLE_LOCK_KEY = 'disable-lock-screen';

const SCREENSAVER_SCHEMA = 'org.gnome.desktop.screensaver'
const SCREEN_OFF_ON_LEAVE_KEY = 'screen-off-on-leave-enabled'

const FADE_TIME_DISABLE = 0

class ScreenBlankNoFade {
    constructor() {
        this.activateFadeOrigin = Main.screenShield._activateFade;
        this.activateOrigin = Main.screenShield.activate;
        this._syncInhibitor = Main.screenShield._syncInhibitor;
        
        this._lockSettings = new Gio.Settings({schema_id: LOCKDOWN_SCHEMA});
        this._lockSettings.connect(`changed::${DISABLE_LOCK_KEY}`, this._syncInhibitor.bind(this));

        this._screenSaverSettings = new Gio.Settings({schema_id: SCREENSAVER_SCHEMA});
        this._screenSaverSettings.connect(`changed::${SCREEN_OFF_ON_LEAVE_KEY}`, this._syncInhibitor.bind(this));

        this._cursorTracker = Meta.CursorTracker.get_for_display(global.display);
        this.enabled = false;
    }

    enable() {
        Main.screenShield._activateFade = _activateFade;
        Main.screenShield.activate = activate;

        this.enabled = true;
    }

    disable() {
        Main.screenShield._activateFade = this.activateFadeOrigin;
        Main.screenShield.activate = this.activateOrigin;

        this.enabled = false;
    }
}

function _activateFade(lightbox, time) {
    Main.uiGroup.set_child_above_sibling(lightbox, null);

    //Screen-Off-On-Leave - Disable Screen Blank Fade
    this.screenoffonleave = this._screenSaverSettings.get_boolean(SCREEN_OFF_ON_LEAVE_KEY);
    if(this.screenoffonleave)
    {
        this.disablelockscreen = this._lockSettings.get_boolean(DISABLE_LOCK_KEY);
        if(this.disablelockscreen)
        {
            lightbox.lightOn(FADE_TIME_DISABLE);
        }
        else
        {
            lightbox.lightOn(time);
        }
    }
    else
    {
        lightbox.lightOn(time);
    }
    this._cursorTracker.set_pointer_visible(false);

    if (this._becameActiveId == 0)
        this._becameActiveId = this.idleMonitor.add_user_active_watch(this._onUserBecameActive.bind(this))
}

function activate(animate) {
        if (this._activationTime === 0)
            this._activationTime = GLib.get_monotonic_time();

        if (!this._ensureUnlockDialog(true))
            return;

        this.actor.show();

        if (Main.sessionMode.currentMode !== 'unlock-dialog') {
            this._isGreeter = Main.sessionMode.isGreeter;
            if (!this._isGreeter)
                Main.sessionMode.pushMode('unlock-dialog');
        }

        //Screen-Off-On-Leave - Disable Screen Blank Fade
        this.screenoffonleaveenabled = this._lockSettings.get_boolean(SCREEN_OFF_ON_LEAVE_KEY);
        if(this.screenoffonleaveenabled)
        {
            this.disablelockscreen = this._lockSettings.get_boolean(DISABLE_LOCK_KEY);
            if(!this.disablelockscreen )
            {
                this._resetLockScreen({
                    animateLockScreen: animate,
                    fadeToBlack: true,
                });
            }

            //Reset DISABLE_LOCK_KEY
            if(this.disablelockscreen)
            {
                this._lockSettings.set_boolean(DISABLE_LOCK_KEY, false);
            }
        }
        else
        {
            this._resetLockScreen({
                animateLockScreen: animate,
                fadeToBlack: true,
            });
        }

        // On wayland, a crash brings down the entire session, so we don't
        // need to defend against being restarted unlocked
        if (!Meta.is_wayland_compositor())
            global.set_runtime_state(LOCKED_STATE_STR, GLib.Variant.new('b', true));

        // We used to set isActive and emit active-changed here,
        // but now we do that from lockScreenShown, which means
        // there is a 0.3 seconds window during which the lock
        // screen is effectively visible and the screen is locked, but
        // the DBus interface reports the screensaver is off.
        // This is because when we emit ActiveChanged(true),
        // gnome-settings-daemon blanks the screen, and we don't want
        // blank during the animation.
        // This is not a problem for the idle fade case, because we
        // activate without animation in that case.
}

var screenblank_nofade = null;
var enabled = false;

export default class ScreenBlankNoFadeExtension extends Extension {
   constructor(metadata) {
        super(metadata);
    }

    enable() {
        if (enabled)
            return;
        screenblank_nofade = new ScreenBlankNoFade();
        screenblank_nofade.enable();
        enabled = true;
    }

    disable() {
        if (!Main.sessionMode.isLocked) {
            screenblank_nofade.disable();
            screenblank_nofade = null
            enabled = false;
        }
    }
}
